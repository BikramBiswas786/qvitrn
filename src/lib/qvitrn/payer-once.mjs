/**
 * One-time use of a payee signature nonce (Q-VITRN product, Hedera testnet jobs).
 * Uses main's existing quota table action_guard_rail_quota (migration 0005): no new table, no
 * schema change. Keys start with "hedera:payer-once:" (these are Hedera testnet
 * payer nonces), so they stay under the Hedera prefix and never touch another seat's rows.
 * A key holds window_start = claim time and can be claimed again only after its TTL.
 */

export const PAYER_ONCE_PREFIX = "hedera:payer-once:";

/** @typedef {{ claimOnce: (key: string, ttlMs: number, now?: number) => Promise<boolean> }} OnceStore */

/** @returns {OnceStore} */
export function memoryOnce() {
  /** @type {Map<string, number>} */
  const seen = new Map();
  return {
    async claimOnce(key, ttlMs, now = Date.now()) {
      const until = seen.get(key);
      if (until !== undefined && until > now) return false;
      seen.set(key, now + ttlMs);
      return true;
    },
  };
}

/**
 * @param {{ query: (text: string, params: unknown[]) => Promise<unknown> }} sql
 * @returns {OnceStore}
 */
export function sqlOnce(sql) {
  return {
    async claimOnce(key, ttlMs, now = Date.now()) {
      const rows = await sql.query(
        `insert into action_guard_rail_quota as q (k, window_start, writes, units)
         values ($1, $2::timestamptz, 1, 0)
         on conflict (k) do update set window_start = excluded.window_start, writes = 1, units = 0
         where q.window_start <= $3::timestamptz
         returning k`,
        [`${PAYER_ONCE_PREFIX}${key}`, new Date(now).toISOString(), new Date(now - ttlMs).toISOString()],
      );
      return Array.isArray(rows) && rows.length > 0;
    },
  };
}

const g = /** @type {{ __qvPayerOnce__?: OnceStore }} */ (/** @type {unknown} */ (globalThis));

/** Durable when DATABASE_URL points at Neon; otherwise per instance. @returns {Promise<OnceStore>} */
export async function payerOnceStore() {
  try {
    const db = await import("../db.ts");
    if (db.dbSource === "neon") return sqlOnce(await db.getSql());
  } catch {
    /* fall through */
  }
  g.__qvPayerOnce__ ??= memoryOnce();
  return g.__qvPayerOnce__;
}
