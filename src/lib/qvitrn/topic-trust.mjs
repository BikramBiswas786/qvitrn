/**
 * Which accounts' Hedera topic messages the Q-VITRN readers accept as records. TESTNET ONLY.
 * Topics 0.0.11345042 and 0.0.11361992 have no submit key, so anyone can post to them;
 * a reader must check the payer. Default: the product operator and the backup desk.
 * HEDERA_OPERATOR_ID (when it names another account) and HEDERA_TRUSTED_WRITERS add more.
 * Names only: no key is read here.
 */

export const PRODUCT_OPERATOR_ID = "0.0.10015230";
export const BACKUP_DESK_ID = "0.0.11383399";

const ACCOUNT = /^0\.0\.[1-9][0-9]{0,9}$/;

/** @param {unknown} value */
function isAccountId(value) {
  return typeof value === "string" && ACCOUNT.test(value);
}

/**
 * @param {Record<string, string | undefined> | undefined} env
 * @returns {Record<string, string | undefined>}
 */
function envOf(env) {
  if (env) return env;
  return typeof process !== "undefined" && process.env ? process.env : {};
}

/** @param {Record<string, string | undefined>} [env] */
export function trustedTopicWriters(env) {
  const e = envOf(env);
  const out = [PRODUCT_OPERATOR_ID, BACKUP_DESK_ID];
  if (isAccountId(e.HEDERA_OPERATOR_ID)) out.push(String(e.HEDERA_OPERATOR_ID));
  for (const item of String(e.HEDERA_TRUSTED_WRITERS ?? "").split(",")) if (isAccountId(item.trim())) out.push(item.trim());
  return [...new Set(out)];
}

/** @param {unknown} payer @param {Record<string, string | undefined>} [env] */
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
