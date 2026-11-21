/**
 * Hedera seat write store: quota counters and one-time keys (replay guard). TESTNET ONLY.
 *
 * Built on main's existing quota table `action_guard_rail_quota` (migration 0005). No new table,
 * no schema change, nothing created at run time. Every Hedera key starts with "hedera:" (Starknet uses
 * "starknet:"), and the store only ever reads or changes rows under that prefix. The next segment
 * ("q:" / "once:") is never a valid IP, so these keys cannot collide with main's shared-rail row
 * "hedera:<ip>" either.
 *  - quota rows:    k = hedera:q:<scope>, window_start = window start, writes, units
 *  - one-time keys: k = hedera:once:<key>, window_start = claim time, writes = 1;
 *                   a key can be claimed again only after its TTL has passed.
 */

export const HEDERA_STORE_TABLE = "action_guard_rail_quota";
export const HEDERA_KEY_PREFIX = "hedera:";

/**
 * @typedef {{ writeCap: number, unitCap: number, units: number, windowMs: number, now?: number }} TakeInput
 * @typedef {{ durable: boolean, take: (key: string, input: TakeInput) => Promise<boolean>, claimOnce: (key: string, ttlMs: number, now?: number) => Promise<boolean> }} HederaStore
 */

/** In-process store. Not durable: production refuses live writes on it. @returns {HederaStore} */
export function memoryStore() {
  /** @type {Map<string, { windowStart: number, writes: number, units: number }>} */
  const rows = new Map();
  /** @type {Map<string, number>} */
  const once = new Map();
  return {
    durable: false,
    async take(key, { writeCap, unitCap, units, windowMs, now = Date.now() }) {
      if (units > unitCap) return false;
      let row = rows.get(key);
      if (!row || now - row.windowStart >= windowMs) row = { windowStart: now, writes: 0, units: 0 };
      if (row.writes + 1 > writeCap || row.units + units > unitCap) {
        rows.set(key, row);
        return false;
      }
      rows.set(key, { windowStart: row.windowStart, writes: row.writes + 1, units: row.units + units });
      return true;
    },
    async claimOnce(key, ttlMs, now = Date.now()) {
      const exp = once.get(key);
      if (exp && exp > now) return false;
      once.set(key, now + ttlMs);
      return true;
    },
  };
}

/**
 * Postgres store on action_guard_rail_quota. Each take/claim is a single atomic statement, so parallel
 * requests cannot all read the same old counter. If the table is missing the query throws, and the
 * gate fails closed (503).
 * @param {{ query: (text: string, params?: unknown[]) => Promise<unknown[]> }} sql
 * @param {{ durable?: boolean }} [opts]
 * @returns {HederaStore}
 */
export function sqlStore(sql, opts = {}) {
  return {
    durable: opts.durable !== false,
    async take(key, { writeCap, unitCap, units, windowMs, now = Date.now() }) {
      if (units > unitCap || writeCap < 1) return false;
      const rows = await sql.query(
        `insert into action_guard_rail_quota as q (k, window_start, writes, units)
         values ($1, $2::timestamptz, 1, $3)
         on conflict (k) do update set
           window_start = case when q.window_start <= $4::timestamptz then excluded.window_start else q.window_start end,
           writes = case when q.window_start <= $4::timestamptz then 1 else q.writes + 1 end,
           units = case when q.window_start <= $4::timestamptz then excluded.units else q.units + excluded.units end
         where q.window_start <= $4::timestamptz or (q.writes + 1 <= $5 and q.units + excluded.units <= $6)
         returning writes`,
        [`${HEDERA_KEY_PREFIX}q:${key}`, new Date(now).toISOString(), units, new Date(now - windowMs).toISOString(), writeCap, unitCap],
      );
      return Array.isArray(rows) && rows.length > 0;
    },
    async claimOnce(key, ttlMs, now = Date.now()) {
      const rows = await sql.query(
        `insert into action_guard_rail_quota as q (k, window_start, writes, units)
         values ($1, $2::timestamptz, 1, 0)
         on conflict (k) do update set window_start = excluded.window_start, writes = 1, units = 0
         where q.window_start <= $3::timestamptz
         returning k`,
        [`${HEDERA_KEY_PREFIX}once:${key}`, new Date(now).toISOString(), new Date(now - ttlMs).toISOString()],
      );
      return Array.isArray(rows) && rows.length > 0;
    },
  };
}
