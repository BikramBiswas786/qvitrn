/**
 * Starknet live-write quota: WRITE_CAP_PER_SESSION per write session and WRITE_CAP_GLOBAL for the
 * whole seat, per hour. A write is counted only after the chain returned a transaction hash.
 *
 * Storage: the shared table action_guard_rail_quota (k, window_start, writes, units), which other
 * seats also use. Every key this module touches starts with "starknet:" (see quotaKey), rows are
 * read and written by exact key only, and nothing is ever deleted. Durable only when DATABASE_URL
 * is set; otherwise the count is per server instance and the response says so.
 */
import { ENV, WINDOW_MS, WRITE_CAP_GLOBAL, WRITE_CAP_PER_SESSION } from "./config.mjs";

type Env = Record<string, string | undefined>;
type Row = { writes: number; windowStart: number };
export type QuotaSql = { query: <T = Record<string, unknown>>(text: string, params?: unknown[]) => Promise<T[]> };

export const QUOTA_TABLE = "action_guard_rail_quota";
export const QUOTA_PREFIX = "starknet:";

/** The only way to build a quota key. Refuses anything that would not start with "starknet:". */
export function quotaKey(...parts: string[]): string {
  const key = [QUOTA_PREFIX.slice(0, -1), ...parts].join(":");
  assertStarknetKey(key);
  return key;
}

export function assertStarknetKey(key: string): string {
  if (typeof key !== "string" || !key.startsWith(QUOTA_PREFIX) || key.length <= QUOTA_PREFIX.length || /[%_*\s]/.test(key)) {
    throw new Error("Starknet quota keys must start with \"starknet:\". Nothing was read or written.");
  }
  return key;
}

const sessionKey = (sid: string) => quotaKey("session", String(sid).replace(/[^0-9a-zA-Z-]/g, "").slice(0, 64) || "none");
const seatKey = () => quotaKey("seat");

const memory = new Map<string, Row>();

function fresh(row: Row | undefined, now: number): Row {
  if (!row || now - row.windowStart >= WINDOW_MS) return { writes: 0, windowStart: now };
  return row;
}

export function quotaDurable(env: Env = process.env) {
  return Boolean((env[ENV.database] ?? "").trim());
}

async function sqlFor(env: Env, override?: QuotaSql | null): Promise<QuotaSql | null> {
  if (override !== undefined) return override;
  if (!quotaDurable(env)) return null;
  try {
    const mod = (await import("@/lib/db")) as { getSql: () => Promise<QuotaSql> };
    return await mod.getSql();
  } catch {
    return null;
  }
}

async function readRow(sql: QuotaSql | null, key: string, now: number): Promise<Row> {
  assertStarknetKey(key);
  if (!sql) return fresh(memory.get(key), now);
  const rows = await sql.query<{ writes: number; window_start: string }>(`select writes, window_start from ${QUOTA_TABLE} where k = $1`, [key]);
  const row = rows.at(-1);
  return fresh(row ? { writes: Number(row.writes || 0), windowStart: Date.parse(String(row.window_start)) || now } : undefined, now);
}

async function writeRow(sql: QuotaSql | null, key: string, row: Row) {
  assertStarknetKey(key);
  if (!sql) {
    memory.set(key, row);
    return;
  }
  await sql.query(
    `insert into ${QUOTA_TABLE} (k, window_start, writes, units) values ($1, $2, $3, 0)
     on conflict (k) do update set window_start = excluded.window_start, writes = excluded.writes`,
    [key, new Date(row.windowStart).toISOString(), row.writes],
  );
}

export type QuotaState = { ok: boolean; durable: boolean; session: number; global: number; detail: string };

export async function checkQuota(sid: string, env: Env = process.env, now = Date.now(), sqlOverride?: QuotaSql | null): Promise<QuotaState> {
  let sql = await sqlFor(env, sqlOverride);
  let session: Row;
  let global: Row;
  try {
    session = await readRow(sql, sessionKey(sid), now);
    global = await readRow(sql, seatKey(), now);
  } catch {
    sql = null;
    session = fresh(memory.get(sessionKey(sid)), now);
    global = fresh(memory.get(seatKey()), now);
  }
  const durable = Boolean(sql);
  const where = durable ? "in the database" : "in this server instance only (no DATABASE_URL), so a cold start resets it";
  const ok = session.writes < WRITE_CAP_PER_SESSION && global.writes < WRITE_CAP_GLOBAL;
  return {
    ok,
    durable,
    session: WRITE_CAP_PER_SESSION - session.writes,
    global: WRITE_CAP_GLOBAL - global.writes,
    detail: ok
      ? `Starknet quota: ${WRITE_CAP_PER_SESSION - session.writes} of ${WRITE_CAP_PER_SESSION} writes left for this session and ${WRITE_CAP_GLOBAL - global.writes} of ${WRITE_CAP_GLOBAL} for the seat this hour, counted ${where}.`
      : `The Starknet seat is paused for this hour (${WRITE_CAP_PER_SESSION} writes per session, ${WRITE_CAP_GLOBAL} for the seat), counted ${where}. Nothing was submitted.`,
  };
}

/** Count one accepted write. Call only after the chain returned a transaction hash. */
export async function countWrite(sid: string, env: Env = process.env, now = Date.now(), sqlOverride?: QuotaSql | null) {
  const keys = [sessionKey(sid), seatKey()];
  const sql = await sqlFor(env, sqlOverride);
  try {
    for (const key of keys) {
      const row = await readRow(sql, key, now);
      await writeRow(sql, key, { writes: row.writes + 1, windowStart: row.windowStart });
    }
  } catch {
    for (const key of keys) {
      const row = fresh(memory.get(key), now);
      memory.set(key, { writes: row.writes + 1, windowStart: row.windowStart });
    }
  }
}

/** Test helper. Clears only this module's in-memory "starknet:" entries; never touches SQL. */
export function resetQuotaMemory() {
  for (const key of [...memory.keys()]) if (key.startsWith(QUOTA_PREFIX)) memory.delete(key);
}
