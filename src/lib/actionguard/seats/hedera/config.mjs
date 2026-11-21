/**
 * Hedera testnet seat (Person 3). Constants and env names only. TESTNET ONLY.
 * The Hedera seat server code lives in this folder (src/lib/actionguard/seats/hedera) and its
 * pages in src/seats/hedera. It must not import Midnight or Starknet code, and Midnight or
 * Starknet code must not import it (see ../hedera-boundary.test.mjs and src/lib/seats/boundary.test.mjs).
 */

export const HEDERA_CHAIN = "hedera";
export const HEDERA_SEAT = "3";
export const HEDERA_NETWORK = "Hedera testnet";
export const HEDERA_MIRROR = "https://testnet.mirrornode.hedera.com";
export const HASHSCAN_TX = "https://hashscan.io/testnet/transaction/";

/** Body field a live write must carry. Anything else is a dry run. */
export const LIVE_CONFIRM = "testnet-move";

/** This seat's own endpoints. The shared /api/rail and the bridge never reach the Hedera signer. */
export const HEDERA_ENDPOINTS = Object.freeze({
  anchor: "/api/rail/hedera",
  session: "/api/rail/hedera/session",
  actionGuard: "/api/action-guard/hedera",
});

/** The session cookie is sent only to this seat's endpoints. */
export const HEDERA_SESSION_COOKIE = "qv_hedera_session";
export const HEDERA_COOKIE_PATHS = Object.freeze(["/api/rail/hedera", "/api/action-guard/hedera"]);

/**
 * Environment variable names read by the Hedera seat. Values are never logged.
 * The operator id/key and fee cap keep the names main already uses for the Hedera seat signer.
 * The session key and writer list are this seat's own; it does not read the shared
 * ACTION_GUARD_COOKIE_KEY or the external HEDERA_SIGNER_URL.
 */
export const ENV = Object.freeze({
  operatorId: "HEDERA_OPERATOR_ID",
  operatorKey: "HEDERA_OPERATOR_KEY",
  sessionKey: "HEDERA_SEAT_SESSION_KEY",
  writers: "HEDERA_SEAT_WRITERS",
  maxFeeTinybar: "HEDERA_TOPIC_MAX_FEE_TINYBAR",
  minOperatorTinybar: "HEDERA_SEAT_MIN_OPERATOR_TINYBAR",
  topic: "ACTION_GUARD_TOPIC_ID",
  database: "DATABASE_URL",
});

/** Default seat operator (the Q-VITRN testnet desk), as on main. */
export const DEFAULT_SEAT_OPERATOR_ID = "0.0.10015230";

/**
 * Accounts allowed to open a live-write session on the Hedera desk by default
 * (the owner's testnet wallets). Override with HEDERA_SEAT_WRITERS (comma separated).
 * An empty HEDERA_SEAT_WRITERS turns live writes off.
 */
export const DEFAULT_SEAT_WRITERS = Object.freeze(["0.0.11353312", "0.0.11353344", "0.0.11367831"]);

export const HEDERA_SEAT_LIMITS = Object.freeze({
  perAccountPerHour: 6,
  perIpPerHour: 6,
  unitsPerHour: 20,
  globalPerDay: 60,
  globalUnitsPerDay: 200,
  hourMs: 60 * 60 * 1000,
  dayMs: 24 * 60 * 60 * 1000,
  nonceTtlMs: 7 * 24 * 60 * 60 * 1000,
});

/** One topic message costs about 0.007–0.016 HBAR; 0.03 HBAR is the cap. */
export const DEFAULT_MAX_FEE_TINYBAR = 3_000_000;
/** Refuse live writes when the seat operator is below this balance (tinybar). */
export const DEFAULT_MIN_OPERATOR_TINYBAR = 2_000_000;

const ACCOUNT = /^0\.0\.[1-9][0-9]{0,9}$/;
const TOPIC = /^0\.0\.[1-9][0-9]{0,9}$/;

/** @param {unknown} value */
export function isAccountId(value) {
  return typeof value === "string" && ACCOUNT.test(value);
}

/** @param {unknown} raw */
function accountList(raw) {
  return String(raw ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter((item) => ACCOUNT.test(item));
}

/**
 * @param {Record<string, string | undefined> | undefined} env
 * @returns {Record<string, string | undefined>}
 */
export function envOf(env) {
  if (env) return env;
  return typeof process !== "undefined" && process.env ? process.env : {};
}

/** @param {Record<string, string | undefined>} [env] */
export function seatOperatorId(env) {
  const raw = envOf(env)[ENV.operatorId];
  return isAccountId(raw) ? String(raw) : DEFAULT_SEAT_OPERATOR_ID;
}

/** @param {Record<string, string | undefined>} [env] */
export function seatWriters(env) {
  const e = envOf(env);
  if (e[ENV.writers] === undefined) return [...DEFAULT_SEAT_WRITERS];
  return accountList(e[ENV.writers]);
}

/** @param {Record<string, string | undefined>} [env] */
export function maxFeeTinybar(env) {
  const n = Number(envOf(env)[ENV.maxFeeTinybar] || "");
  return Number.isInteger(n) && n > 0 && n <= 100_000_000 ? n : DEFAULT_MAX_FEE_TINYBAR;
}

/** @param {Record<string, string | undefined>} [env] */
export function minOperatorTinybar(env) {
  const raw = Number(envOf(env)[ENV.minOperatorTinybar]);
  return Number.isFinite(raw) && raw >= 0 ? Math.trunc(raw) : DEFAULT_MIN_OPERATOR_TINYBAR;
}

/** @param {Record<string, string | undefined>} [env] */
export function seatTopicId(env) {
  const raw = envOf(env)[ENV.topic];
  return raw && TOPIC.test(raw) ? raw : "0.0.11345042";
}

/** @param {unknown} value seat or chain from a request body; only used to refuse a mismatch. */
export function isOtherSeat(value) {
  const v = String(value ?? "").trim().toLowerCase();
  if (!v) return false;
  return !["3", "hedera", "person 3", "person-3"].includes(v);
}
