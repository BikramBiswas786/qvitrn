/**
 * Starknet live-write quota: WRITE_CAP_PER_SESSION per write session and WRITE_CAP_GLOBAL for the
 * whole seat, per hour. A write is counted only after the chain accepted it.
 * Durable only when DATABASE_URL is set (table starknet_seat_quota). Otherwise it is per server
 * instance and resets on a cold start; the response says which.
 */
import { ENV, WINDOW_MS, WRITE_CAP_GLOBAL, WRITE_CAP_PER_SESSION } from "./config.mjs";

type Env = Record<string, string | undefined>;
type Row = { writes: number; windowStart: number };
type SqlLike = { query: <T = Record<string, unknown>>(text: string, params?: unknown[]) => Promise<T[]> };

const memory = new Map<string, Row>();

function fresh(row: Row | undefined, now: number): Row {
  if (!row || now - row.windowStart >= WINDOW_MS) return { writes: 0, windowStart: now };
  return row;
}

export function quotaDurable(env: Env = process.env) {
  return Boolean((env[ENV.database] ?? "").trim());
}

async function sqlOrNull(env: Env): Promise<SqlLike | null> {
  if (!quotaDurable(env)) return null;
  try {
    const mod = (await import("@/lib/db")) as { getSql: () => Promise<SqlLike> };
    return await mod.getSql();
  } catch {
    return null;
  }
}

async function readRow(sql: SqlLike | null, key: string, now: number): Promise<Row> {
  if (!sql) return fresh(memory.get(key), now);
  const rows = await sql.query<{ writes: number; window_start: string }>(`select writes, window_start from starknet_seat_quota where k = $1`, [key]);
  const row = rows.at(-1);
  return fresh(row ? { writes: Number(row.writes || 0), windowStart: Date.parse(String(row.window_start)) || now } : undefined, now);
}

async function writeRow(sql: SqlLike | null, key: string, row: Row) {
  if (!sql) {
    memory.set(key, row);
    return;
  }
  await sql.query(
    `insert into starknet_seat_quota (k, window_start, writes) values ($1, $2, $3)
     on conflict (k) do update set window_start = excluded.window_start, writes = excluded.writes`,
    [key, new Date(row.windowStart).toISOString(), row.writes],
  );
}

export type QuotaState = { ok: boolean; durable: boolean; session: number; global: number; detail: string };

export async function checkQuota(sid: string, env: Env = process.env, now = Date.now()): Promise<QuotaState> {
  let sql = await sqlOrNull(env);
  let session: Row;
  let global: Row;
  try {
    session = await readRow(sql, `session:${sid}`, now);
    global = await readRow(sql, "global", now);
  } catch {
    sql = null;
    session = fresh(memory.get(`session:${sid}`), now);
    global = fresh(memory.get("global"), now);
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
export async function countWrite(sid: string, env: Env = process.env, now = Date.now()) {
  let sql = await sqlOrNull(env);
  try {
    for (const key of [`session:${sid}`, "global"]) {
      const row = await readRow(sql, key, now);
      await writeRow(sql, key, { writes: row.writes + 1, windowStart: row.windowStart });
    }
  } catch {
    sql = null;
    for (const key of [`session:${sid}`, "global"]) {
      const row = fresh(memory.get(key), now);
      memory.set(key, { writes: row.writes + 1, windowStart: row.windowStart });
    }
  }
}

export function resetQuotaMemory() {
  memory.clear();
}
