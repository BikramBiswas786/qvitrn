/**
 * Hedera seat (Person 3) configuration. TESTNET ONLY.
 * This module must not import Midnight or Starknet code.
 */

export const HEDERA_NETWORK = "testnet";
export const HEDERA_MIRROR = "https://testnet.mirrornode.hedera.com";

/** Desk accounts that may write records the Hedera seat trusts. */
export const HEDERA_OPERATOR_ID = "0.0.10015230";
export const HEDERA_BACKUP_DESK_ID = "0.0.11383399";

/**
 * Accounts allowed to open a live-write session on the Hedera desk by default
 * (the owner's testnet wallets / faucet guardians). Override with HEDERA_RAIL_WRITERS
 * (comma separated). An empty HEDERA_RAIL_WRITERS turns live writes off.
 */
export const DEFAULT_RAIL_WRITERS = Object.freeze(["0.0.11353312", "0.0.11353344", "0.0.11367831"]);

export const HEDERA_RAIL_LIMITS = Object.freeze({
  perAccountPerHour: 6,
  perIpPerHour: 6,
  unitsPerHour: 20,
  globalPerDay: 60,
  globalUnitsPerDay: 200,
  hourMs: 60 * 60 * 1000,
  dayMs: 24 * 60 * 60 * 1000,
  nonceTtlMs: 7 * 24 * 60 * 60 * 1000,
});

/** Refuse live writes when the desk account is below this balance (tinybar). */
export const DEFAULT_MIN_OPERATOR_TINYBAR = 2_000_000;

const ACCOUNT = /^0\.0\.[1-9][0-9]{0,9}$/;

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
function envOf(env) {
  if (env) return env;
  return typeof process !== "undefined" && process.env ? process.env : {};
}

/**
 * Accounts whose topic messages the Hedera seat treats as its own records.
 * Default: operator and backup desk. Add more with HEDERA_TRUSTED_WRITERS.
 * @param {Record<string, string | undefined>} [env]
 */
export function trustedTopicWriters(env) {
  const e = envOf(env);
  const out = [HEDERA_OPERATOR_ID, HEDERA_BACKUP_DESK_ID];
  if (isAccountId(e.HEDERA_OPERATOR_ID)) out.push(String(e.HEDERA_OPERATOR_ID));
  out.push(...accountList(e.HEDERA_TRUSTED_WRITERS));
  return [...new Set(out)];
}

/**
 * @param {unknown} payer
 * @param {Record<string, string | undefined>} [env]
 */
export function isTrustedTopicWriter(payer, env) {
  return isAccountId(payer) && trustedTopicWriters(env).includes(String(payer));
}

/**
 * Payer account of a mirror topic message row (chunked or not).
 * @param {{ payer_account_id?: string, chunk_info?: { initial_transaction_id?: { account_id?: string } } | null } | null | undefined} row
 */
export function messagePayer(row) {
  if (!row) return "";
  return String(row.payer_account_id || row.chunk_info?.initial_transaction_id?.account_id || "");
}

/** @param {Record<string, string | undefined>} [env] */
export function railWriters(env) {
  const e = envOf(env);
  if (e.HEDERA_RAIL_WRITERS === undefined) return [...DEFAULT_RAIL_WRITERS];
  return accountList(e.HEDERA_RAIL_WRITERS);
}

/** @param {Record<string, string | undefined>} [env] */
export function minOperatorTinybar(env) {
  const raw = Number(envOf(env).HEDERA_MIN_OPERATOR_TINYBAR);
  return Number.isFinite(raw) && raw >= 0 ? Math.trunc(raw) : DEFAULT_MIN_OPERATOR_TINYBAR;
}
