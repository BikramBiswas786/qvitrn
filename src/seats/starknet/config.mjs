/**
 * Starknet Sepolia seat (Person 2). Constants only.
 * This folder is the whole Starknet seat. It must not import Midnight or Hedera code,
 * and Midnight or Hedera code must not import it (see boundary.test.mjs).
 */

export const STARKNET_CHAIN = "starknet";
export const STARKNET_SEAT = "2";
export const STARKNET_NETWORK = "Starknet Sepolia";

/** felt252 short string "SN_SEPOLIA". Every other chain id is refused before signing. */
export const SN_SEPOLIA = "0x534e5f5345504f4c4941";

export const DEFAULT_RPC_URL = "https://starknet-sepolia.drpc.org";
export const DEFAULT_ACCOUNT_ADDRESS = "0x00e57e84788fd40d5b49440010964d0452e06825eead73465bb763a2bff5b422";

/**
 * The record is written as `approve(self, value)` calls on the existing Sepolia QVUSD rail.
 * Each call emits an ERC-20 `Approval(owner = desk, spender = desk, value)` event whose
 * `value` is the digest (or the post-quantum binding), readable on Voyager.
 * No token moves. A self-allowance cannot move funds anywhere else.
 */
export const RECORD_CONTRACT = "0x033c092720406ce8e381932464219119ed90cc0bab7a307ee6af8bd3e11421da";
export const RECORD_ENTRYPOINT = "approve";

export const VOYAGER_TX = "https://sepolia.voyager.online/tx/";

/** Body field a live write must carry. Anything else is a dry run. */
export const LIVE_CONFIRM = "starknet-sepolia-record";

export const SESSION_COOKIE = "qv_starknet_session";
export const COOKIE_PATH = "/api/rail/starknet";
export const SESSION_TTL_MS = 8 * 60 * 60 * 1000;

export const WINDOW_MS = 60 * 60 * 1000;
export const WRITE_CAP_PER_SESSION = 6;
export const WRITE_CAP_GLOBAL = 24;

export const DEFAULT_MAX_FEE_STRK = "0.3";
export const SUBMIT_WAIT_MS = 90 * 1000;

export const STORAGE_PREFIX = "qv-starknet-pq@1:";

/** Environment variable names read by the Starknet seat. Values are never logged. */
export const ENV = {
  privateKey: "STARKNET_PRIVATE_KEY",
  accountAddress: "STARKNET_ACCOUNT_ADDRESS",
  rpcUrl: "STARKNET_RPC_URL",
  sessionSecret: "STARKNET_SESSION_SECRET",
  deskCode: "STARKNET_DESK_CODE",
  maxFeeStrk: "STARKNET_MAX_FEE_STRK",
  database: "DATABASE_URL",
};

/**
 * Parse a decimal STRK amount into FRI (1 STRK = 10^18 FRI). Returns null when the text is not a positive decimal.
 * @param {unknown} text
 */
export function strkToFri(text) {
  const raw = String(text ?? "").trim();
  if (!/^\d+(\.\d{1,18})?$/.test(raw)) return null;
  const [whole, frac = ""] = raw.split(".");
  const fri = BigInt(whole) * 10n ** 18n + BigInt((frac + "0".repeat(18)).slice(0, 18));
  return fri > 0n ? fri : null;
}

/** @param {bigint} fri */
export function friToStrk(fri) {
  const whole = fri / 10n ** 18n;
  const frac = (fri % 10n ** 18n).toString().padStart(18, "0").replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : whole.toString();
}
