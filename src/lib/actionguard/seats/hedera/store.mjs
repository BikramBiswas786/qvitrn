/**
 * Hedera seat write store: quota counters and one-time keys (replay guard).
 * Separate tables from the shared Action Guard quota, so Hedera limits never
 * touch the Midnight or Starknet desks.
 */

export const HEDERA_STORE_SQL = Object.freeze([
  `create table if not exists hedera_rail_quota (
    k text primary key,
    window_start timestamptz not null,
    writes integer not null default 0,
    units integer not null default 0
  )`,
  `create table if not exists hedera_rail_replay (
    k text primary key,
    expires_at timestamptz not null
  )`,
]);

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
 * Postgres store. Each take/claim is a single atomic statement, so parallel
 * requests cannot all read the same old counter.
 * @param {{ query: (text: string, params?: unknown[]) => Promise<unknown[]> }} sql
 * @param {{ durable?: boolean }} [opts]
 * @returns {HederaStore}
 */
export function sqlStore(sql, opts = {}) {
  /** @type {Promise<void> | null} */
  let ready = null;
  const ensure = () =>
    (ready ??= (async () => {
      for (const statement of HEDERA_STORE_SQL) await sql.query(statement, []);
    })().catch((error) => {
      ready = null;
      throw error;
    }));
  return {
    durable: opts.durable !== false,
    async take(key, { writeCap, unitCap, units, windowMs, now = Date.now() }) {
      if (units > unitCap || writeCap < 1) return false;
      await ensure();
      const rows = await sql.query(
        `insert into hedera_rail_quota as q (k, window_start, writes, units)
         values ($1, $2::timestamptz, 1, $3)
         on conflict (k) do update set
           window_start = case when q.window_start <= $4::timestamptz then excluded.window_start else q.window_start end,
           writes = case when q.window_start <= $4::timestamptz then 1 else q.writes + 1 end,
           units = case when q.window_start <= $4::timestamptz then excluded.units else q.units + excluded.units end
         where q.window_start <= $4::timestamptz or (q.writes + 1 <= $5 and q.units + excluded.units <= $6)
         returning writes`,
        [key, new Date(now).toISOString(), units, new Date(now - windowMs).toISOString(), writeCap, unitCap],
      );
      return Array.isArray(rows) && rows.length > 0;
    },
    async claimOnce(key, ttlMs, now = Date.now()) {
      await ensure();
      const rows = await sql.query(
        `insert into hedera_rail_replay as r (k, expires_at)
         values ($1, $2::timestamptz)
         on conflict (k) do update set expires_at = excluded.expires_at
         where r.expires_at <= $3::timestamptz
         returning k`,
        [key, new Date(now + ttlMs).toISOString(), new Date(now).toISOString()],
      );
      return Array.isArray(rows) && rows.length > 0;
    },
  };
}
