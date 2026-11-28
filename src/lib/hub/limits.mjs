/**
 * Abuse limits for the free hub desks (item 4c).
 *
 * Why this exists: every hub write names the desk operator as payee, so they all share one
 * 20-an-hour payee allowance on the topic (ledger.server.ts SEAL_LIMITS.perAccountPerHour).
 * Before this, one address could use all 20 and lock everyone else out for the hour.
 *
 * Pattern: the same as payer-once.mjs and actionguard/seats/limit.server.ts. Durable in
 * Postgres (the existing action_guard_rail_quota table, no new table) when DATABASE_URL points
 * at Neon; otherwise counted per server instance, and the refusal text says so.
 */

export { HUB_CAPS, capText, capCount, checkEnvelope, FILE_TOO_LARGE, fileTooLarge } from "./caps.mjs";

export const HUB_WRITE_PREFIX = "hedera:hub-write:";

/** Tools the four hub desks write with. A job outside this list is not a hub write. */
export const HUB_TOOLS = Object.freeze(["file_proof", "algorithm_inventory", "room_release"]);

export const HUB_LIMITS = Object.freeze({
  /** Hub writes one address may make per rolling hour. Desk 2 needs two per release. */
  perIpPerHour: 6,
  windowMs: 60 * 60 * 1000,
});

/**
 * Prefer the platform-set client address; a client cannot overwrite x-vercel-forwarded-for.
 * @param {{ headers: Headers }} request
 */
export function hubClientIp(request) {
  const pick = (/** @type {string} */ name) => request.headers.get(name)?.split(",")[0]?.trim() || "";
  return pick("x-vercel-forwarded-for") || pick("x-real-ip") || pick("x-forwarded-for") || "unknown";
}

/**
 * A hub write is a hub-tool job paid by the shared operator account.
 * @param {unknown} job
 * @param {string} operatorId
 */
export function isHubJob(job, operatorId) {
  if (!job || typeof job !== "object") return false;
  const row = /** @type {{ tool?: string, payeeAccountId?: string }} */ (job);
  return HUB_TOOLS.includes(String(row.tool)) && row.payeeAccountId === operatorId;
}

/**
 * @typedef {{ ok: boolean, windowStart: number }} Take
 * @typedef {{ persistent: boolean, take: (key: string, cap: number, windowMs: number, now: number) => Promise<Take> }} HubIpLimiter
 */

/** @returns {HubIpLimiter} counts in this process only */
export function memoryHubIpLimiter() {
  /** @type {Map<string, { writes: number, windowStart: number }>} */
  const rows = new Map();
  return {
    persistent: false,
    async take(key, cap, windowMs, now) {
      let row = rows.get(key);
      if (!row || now - row.windowStart >= windowMs) row = { writes: 0, windowStart: now };
      if (row.writes >= cap) {
        rows.set(key, row);
        return { ok: false, windowStart: row.windowStart };
      }
      row.writes += 1;
      rows.set(key, row);
      return { ok: true, windowStart: row.windowStart };
    },
  };
}

/**
 * One atomic statement: the row is only bumped while it is under the cap or its window is over,
 * so racing requests cannot pass the cap and refused tries are not counted.
 * @param {{ query: (text: string, params: unknown[]) => Promise<unknown> }} sql
 * @returns {HubIpLimiter}
 */
export function sqlHubIpLimiter(sql) {
  return {
    persistent: true,
    async take(key, cap, windowMs, now) {
      const at = new Date(now).toISOString();
      const rows = await sql.query(
        `insert into action_guard_rail_quota as q (k, window_start, writes, units)
         values ($1, $2::timestamptz, 1, 0)
         on conflict (k) do update set
           window_start = case when q.window_start <= $3::timestamptz then excluded.window_start else q.window_start end,
           writes = case when q.window_start <= $3::timestamptz then 1 else q.writes + 1 end
         where q.window_start <= $3::timestamptz or q.writes < $4
         returning writes, window_start`,
        [`${HUB_WRITE_PREFIX}${key}`, at, new Date(now - windowMs).toISOString(), cap],
      );
      const row = Array.isArray(rows) ? rows[0] : undefined;
      if (row) return { ok: true, windowStart: Date.parse(String(row.window_start)) || now };
      const current = await sql.query(`select window_start from action_guard_rail_quota where k = $1`, [`${HUB_WRITE_PREFIX}${key}`]);
      const start = Array.isArray(current) && current[0] ? Date.parse(String(current[0].window_start)) : now;
      return { ok: false, windowStart: Number.isFinite(start) ? start : now };
    },
  };
}

const g = /** @type {{ __qvHubIpLimiter__?: HubIpLimiter }} */ (/** @type {unknown} */ (globalThis));

/** Durable when DATABASE_URL points at Neon; otherwise per instance. @returns {Promise<HubIpLimiter>} */
export async function hubIpLimiter() {
  try {
    const db = await import("../db.ts");
    if (db.dbSource === "neon") return sqlHubIpLimiter(await db.getSql());
  } catch {
    /* fall through */
  }
  g.__qvHubIpLimiter__ ??= memoryHubIpLimiter();
  return g.__qvHubIpLimiter__;
}

export const INSTANCE_ONLY_NOTE =
  "This limit is counted on this server instance only and resets when the instance restarts, so it is a brake, not a guarantee.";

/**
 * Take one hub write for an address.
 * @param {HubIpLimiter} limiter
 * @param {string} ip
 * @param {number} [now]
 */
export async function takeHubWrite(limiter, ip, now = Date.now()) {
  const key = String(ip || "unknown");
  const result = await limiter.take(key, HUB_LIMITS.perIpPerHour, HUB_LIMITS.windowMs, now);
  if (result.ok) return { ok: true, persistent: limiter.persistent, detail: "" };
  const minutes = Math.max(1, Math.ceil((result.windowStart + HUB_LIMITS.windowMs - now) / 60000));
  const base = `This network address has used its ${HUB_LIMITS.perIpPerHour} free hub writes for this hour. Other visitors are not affected. Try again in about ${minutes} min. Nothing was written.`;
  return { ok: false, persistent: limiter.persistent, detail: limiter.persistent ? base : `${base} ${INSTANCE_ONLY_NOTE}` };
}

/**
 * The shared-payee refusal, for hub writes. The old text said "your account", which was false.
 * @param {number} cap
 * @param {number} minutes
 */
export function sharedPayeeCapDetail(cap, minutes) {
  return `The free hub desks have a shared allowance of ${cap} writes an hour, and it is used up. Try again in about ${minutes} min. Nothing was written.`;
}
