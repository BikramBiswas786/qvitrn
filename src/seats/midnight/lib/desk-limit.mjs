/**
 * Midnight write quota and nonce store. Midnight only; tables are midnight_write_quota and
 * midnight_write_nonce (migrations/0006_midnight_desk.sql).
 * The quota is a reservation: one atomic upsert per key holds a slot while a write is in flight, so
 * parallel presses cannot overrun the cap. A failed write gives the slot back, so only successful
 * writes stay counted.
 * If a database is configured and the query fails, the write is refused (fail closed).
 */
export const MIDNIGHT_IP_WRITES = 12;
export const MIDNIGHT_GLOBAL_WRITES = 30;
export const MIDNIGHT_WINDOW_MS = 60 * 60 * 1000;

const memoryQuota = new Map();
const memoryNonces = new Map();

/** @typedef {{ query: (text: string, params?: unknown[]) => Promise<any[]> }} Sql */

const QUOTA_SQL = `insert into midnight_write_quota (k, window_start, writes)
values ($1, $2, 1)
on conflict (k) do update set
  window_start = case when midnight_write_quota.window_start <= $3 then excluded.window_start else midnight_write_quota.window_start end,
  writes = case when midnight_write_quota.window_start <= $3 then 1 else midnight_write_quota.writes + 1 end
where midnight_write_quota.window_start <= $3 or midnight_write_quota.writes < $4
returning writes`;

const RELEASE_SQL = `update midnight_write_quota set writes = greatest(writes - 1, 0)
where k = $1 and window_start > $2`;

const NONCE_SQL = `insert into midnight_write_nonce (nonce, used_at) values ($1, $2)
on conflict (nonce) do nothing
returning nonce`;

/** @param {string} key @param {number} cap @param {number} now */
function takeMemory(key, cap, now) {
  const row = memoryQuota.get(key);
  if (!row || now - row.windowStart >= MIDNIGHT_WINDOW_MS) {
    memoryQuota.set(key, { writes: 1, windowStart: now });
    return true;
  }
  if (row.writes >= cap) return false;
  row.writes += 1;
  return true;
}

/** @param {string} key @param {number} now */
function releaseMemory(key, now) {
  const row = memoryQuota.get(key);
  if (row && now - row.windowStart < MIDNIGHT_WINDOW_MS && row.writes > 0) row.writes -= 1;
}

/**
 * @param {Sql | null} sql
 * @param {string} key
 * @param {number} now
 */
async function release(sql, key, now) {
  if (!sql) return releaseMemory(key, now);
  await sql.query(RELEASE_SQL, [key, new Date(now - MIDNIGHT_WINDOW_MS).toISOString()]);
}

/**
 * @param {Sql | null} sql
 * @param {string} key
 * @param {number} cap
 * @param {number} now
 */
async function take(sql, key, cap, now) {
  if (!sql) return takeMemory(key, cap, now);
  const rows = await sql.query(QUOTA_SQL, [key, new Date(now).toISOString(), new Date(now - MIDNIGHT_WINDOW_MS).toISOString(), cap]);
  return Array.isArray(rows) && rows.length > 0;
}

/**
 * Reserve one live Midnight write for this address and for the whole desk.
 * @param {{ sql: Sql | null, ip: string, now?: number }} input
 */
export async function takeMidnightWrite({ sql, ip, now = Date.now() }) {
  try {
    if (!(await take(sql, `midnight:ip:${ip || "unknown"}`, MIDNIGHT_IP_WRITES, now))) {
      return { ok: false, detail: `The Midnight desk is paused for this address this hour (${MIDNIGHT_IP_WRITES} live writes). Nothing was submitted.` };
    }
    if (!(await take(sql, "midnight:global", MIDNIGHT_GLOBAL_WRITES, now))) {
      await release(sql, `midnight:ip:${ip || "unknown"}`, now).catch(() => undefined);
      return { ok: false, detail: `The Midnight desk is paused for everyone this hour (${MIDNIGHT_GLOBAL_WRITES} live writes). Nothing was submitted.` };
    }
    return { ok: true, persistent: Boolean(sql), detail: "Live write reserved." };
  } catch {
    return { ok: false, detail: "The Midnight quota store did not answer. Nothing was submitted." };
  }
}

/**
 * Give back a reservation after a write that did not land. Best effort: a failed release only
 * makes the cap stricter, never looser.
 * @param {{ sql: Sql | null, ip: string, now?: number }} input
 */
export async function releaseMidnightWrite({ sql, ip, now = Date.now() }) {
  try {
    await release(sql, `midnight:ip:${ip || "unknown"}`, now);
    await release(sql, "midnight:global", now);
    return true;
  } catch {
    return false;
  }
}

/**
 * Use a write nonce once. A second use is refused.
 * @param {{ sql: Sql | null, nonce: string, now?: number }} input
 */
export async function useMidnightNonce({ sql, nonce, now = Date.now() }) {
  if (!/^[0-9a-f]{32}$/.test(String(nonce))) return { ok: false, detail: "Bad nonce." };
  if (!sql) {
    for (const [k, at] of memoryNonces) if (now - at > 24 * MIDNIGHT_WINDOW_MS) memoryNonces.delete(k);
    if (memoryNonces.has(nonce)) return { ok: false, replay: true, detail: "This nonce was already used. Replays are refused. Nothing was submitted." };
    memoryNonces.set(nonce, now);
    return { ok: true, detail: "Nonce recorded." };
  }
  try {
    const rows = await sql.query(NONCE_SQL, [nonce, new Date(now).toISOString()]);
    if (!Array.isArray(rows) || rows.length === 0) return { ok: false, replay: true, detail: "This nonce was already used. Replays are refused. Nothing was submitted." };
    return { ok: true, detail: "Nonce recorded." };
  } catch {
    return { ok: false, detail: "The Midnight nonce store did not answer. Nothing was submitted." };
  }
}

/** Test hook. */
export function resetMidnightMemory() {
  memoryQuota.clear();
  memoryNonces.clear();
}
