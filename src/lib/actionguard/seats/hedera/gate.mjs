/**
 * Hedera seat live-write gate. TESTNET ONLY. Pure logic with injected
 * dependencies, so it can be tested without a network or a database.
 *
 * A live Hedera write needs, in order:
 *  1. a same-origin request (a browser hint, not authentication),
 *  2. the Hedera chain / seat 3 (any other chain or seat is refused),
 *  3. confirm "testnet-move" (otherwise it is a dry run),
 *  4. a Hedera owner session signed by an allowed account,
 *  5. a fresh nonce (one-time, kept in the durable store),
 *  6. a durable store in production (fails closed),
 *  7. enough desk HBAR,
 *  8. per-account, per-IP and global quotas (atomic).
 */
import { asChain, seatMatchesChain } from "../ids.mjs";
import { HEDERA_RAIL_LIMITS, minOperatorTinybar, railWriters } from "./config.mjs";

export const HEDERA_NONCE_RE = /^[0-9a-zA-Z]{16,80}$/;

/** @param {number} status @param {string} code @param {string} detail */
function deny(status, code, detail) {
  return { ok: /** @type {const} */ (false), status, code, detail };
}

/** @param {unknown} amount */
export function hederaUnits(amount) {
  const n = Math.trunc(Number(amount ?? 1));
  if (!Number.isInteger(n) || n < 1 || n > 100) return null;
  return n;
}

/** @param {{ dryRun?: unknown, confirm?: unknown } | null | undefined} body */
export function hederaLiveRequested(body) {
  if (body?.dryRun === true) return false;
  return body?.confirm === "testnet-move";
}

/**
 * @param {{
 *   sameOrigin: boolean,
 *   body: Record<string, any> | null | undefined,
 *   session: { account: string, exp: number } | null,
 *   ip: string,
 *   nonceKey?: string,
 *   now?: number,
 * }} input
 * @param {{
 *   store: import("./store.mjs").HederaStore,
 *   production: boolean,
 *   env?: Record<string, string | undefined>,
 *   operatorBalance?: () => Promise<number | null>,
 * }} deps
 */
export async function checkHederaWrite(input, deps) {
  const env = deps.env ?? (typeof process !== "undefined" ? process.env : {});
  const now = input.now ?? Date.now();
  if (!input.sameOrigin) return deny(403, "origin", "This request did not come from this site.");
  const body = input.body ?? {};
  if (body.chain && asChain(body.chain) !== "hedera") {
    return deny(403, "chain", `This hedera desk does not write ${asChain(body.chain) || "another chain"}.`);
  }
  if (body.seat && !seatMatchesChain(body.seat, "hedera")) return deny(403, "seat", `Seat ${body.seat} does not match the hedera desk.`);
  const units = hederaUnits(body.amount);
  if (units === null) return deny(400, "amount", "Amount must be a whole number from 1 to 100 raw units.");
  if (!hederaLiveRequested(body)) return { ok: /** @type {const} */ (true), live: false, units, account: "", nonce: "" };

  const session = input.session;
  if (!session || session.exp <= now) {
    return deny(401, "session", "Live Hedera writes need a Hedera owner session: sign the challenge with an allowed Hedera testnet account. Nothing was submitted.");
  }
  if (!railWriters(env).includes(session.account)) {
    return deny(403, "writer", "This Hedera account is not on the live-write list. Nothing was submitted.");
  }
  const nonce = String(input.nonceKey ?? body.nonce ?? "");
  if (!input.nonceKey && !HEDERA_NONCE_RE.test(nonce)) {
    return deny(400, "nonce", "Live Hedera writes need a fresh nonce of 16 to 80 letters or digits. Nothing was submitted.");
  }
  if (!nonce) return deny(400, "nonce", "Live Hedera writes need a nonce. Nothing was submitted.");
  if (units > HEDERA_RAIL_LIMITS.unitsPerHour) return deny(400, "amount", `At most ${HEDERA_RAIL_LIMITS.unitsPerHour} raw units per hour on the Hedera desk.`);
  if (deps.production && !deps.store.durable) {
    return deny(503, "store", "The durable Hedera write store (DATABASE_URL) is not configured. Live Hedera writes are refused. Nothing was submitted.");
  }
  if (deps.operatorBalance) {
    let balance = null;
    try {
      balance = await deps.operatorBalance();
    } catch {
      balance = null;
    }
    if (typeof balance === "number" && balance < minOperatorTinybar(env)) {
      return deny(503, "balance", "The Hedera desk account is low on test HBAR. Live Hedera writes are paused until the owner tops it up. Nothing was submitted.");
    }
  }
  try {
    if (!(await deps.store.claimOnce(`nonce:${nonce}`, HEDERA_RAIL_LIMITS.nonceTtlMs, now))) {
      return deny(409, "replay", "This nonce was already used. Nothing new was submitted.");
    }
    const L = HEDERA_RAIL_LIMITS;
    const hour = { units, windowMs: L.hourMs, now };
    if (!(await deps.store.take(`acct:${session.account}`, { ...hour, writeCap: L.perAccountPerHour, unitCap: L.unitsPerHour }))) {
      return deny(429, "quota-account", `This Hedera account is paused for this hour (${L.perAccountPerHour} live writes or ${L.unitsPerHour} raw units). Nothing was submitted.`);
    }
    if (!(await deps.store.take(`ip:${input.ip || "unknown"}`, { ...hour, writeCap: L.perIpPerHour, unitCap: L.unitsPerHour }))) {
      return deny(429, "quota-ip", `This address is paused for this hour (${L.perIpPerHour} live Hedera writes). Nothing was submitted.`);
    }
    if (!(await deps.store.take("global", { units, windowMs: L.dayMs, now, writeCap: L.globalPerDay, unitCap: L.globalUnitsPerDay }))) {
      return deny(429, "quota-global", `The Hedera desk reached today's cap (${L.globalPerDay} live writes). Nothing was submitted.`);
    }
  } catch {
    return deny(503, "store", "The Hedera write store did not answer. Nothing was submitted.");
  }
  return { ok: /** @type {const} */ (true), live: true, units, account: session.account, nonce };
}
