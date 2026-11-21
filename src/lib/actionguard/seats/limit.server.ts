/**
 * Persistent live-write quota for Action Guard rails.
 * Uses the app database when it is available so a cold start does not reset the cap.
 */
const WRITE_CAP = 6;
const UNIT_CAP = 20;
const WINDOW_MS = 60 * 60 * 1000;

type Quota = { writes: number; units: number; windowStart: number };

const memory = new Map<string, Quota>();

function empty(now: number): Quota {
  return { writes: 0, units: 0, windowStart: now };
}

function fresh(row: Quota, now: number): Quota {
  if (now - row.windowStart >= WINDOW_MS) return empty(now);
  return row;
}

async function sqlOrNull() {
  try {
    const { getSql } = await import("../../db");
    return await getSql();
  } catch {
    return null;
  }
}

/**
 * Reserve one live write. Call before submitting. Returns ok:false on 429.
 * @param chain midnight | starknet | hedera
 * @param ip client address
 * @param units raw units for this write (1–100)
 */
export async function consumeRailQuota(chain: string, ip: string, units: number): Promise<{ ok: boolean; persistent: boolean; remaining: number; detail: string }> {
  const key = `${chain}:${ip || "unknown"}`;
  const now = Date.now();
  const amount = Math.max(1, Math.min(100, Math.trunc(units || 1)));
  const sql = await sqlOrNull();
  if (sql) {
    try {
      await sql.query(
        `insert into action_guard_rail_quota (k, window_start, writes, units)
         values ($1, $2, 0, 0)
         on conflict (k) do nothing`,
        [key, new Date(now).toISOString()],
      );
      const rows = await sql.query<{ writes: number; units: number; window_start: string }>(
        `select writes, units, window_start from action_guard_rail_quota where k = $1`,
        [key],
      );
      const current = fresh({
        writes: Number(rows.at(-1)?.writes || 0),
        units: Number(rows.at(-1)?.units || 0),
        windowStart: rows.at(-1)?.window_start ? Date.parse(String(rows.at(-1)?.window_start)) || now : now,
      }, now);
      if (current.writes >= WRITE_CAP || current.units + amount > UNIT_CAP) {
        return { ok: false, persistent: true, remaining: 0, detail: `This ${chain} desk is paused for this hour (${WRITE_CAP} live writes or ${UNIT_CAP} raw units). Nothing was submitted.` };
      }
      const next = { writes: current.writes + 1, units: current.units + amount, windowStart: current.windowStart };
      await sql.query(
        `update action_guard_rail_quota set window_start = $2, writes = $3, units = $4 where k = $1`,
        [key, new Date(next.windowStart).toISOString(), next.writes, next.units],
      );
      return { ok: true, persistent: true, remaining: WRITE_CAP - next.writes, detail: "Live write counted on the desk quota." };
    } catch {
      /* fall through to memory */
    }
  }
  const current = fresh(memory.get(key) || empty(now), now);
  if (current.writes >= WRITE_CAP || current.units + amount > UNIT_CAP) {
    memory.set(key, current);
    return { ok: false, persistent: false, remaining: 0, detail: `This ${chain} desk is paused for this hour (${WRITE_CAP} live writes or ${UNIT_CAP} raw units). Nothing was submitted.` };
  }
  const next = { writes: current.writes + 1, units: current.units + amount, windowStart: current.windowStart };
  memory.set(key, next);
  return { ok: true, persistent: false, remaining: WRITE_CAP - next.writes, detail: "Live write counted in this process. Set DATABASE_URL so the cap survives a cold start." };
}

export const RAIL_WRITE_CAP = WRITE_CAP;
export const RAIL_UNIT_CAP = UNIT_CAP;
