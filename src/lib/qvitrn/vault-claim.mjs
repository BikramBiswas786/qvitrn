/**
 * The FILECREATE transaction memo that records one paid vault claim:
 *   "qv-vault <canonical payment tx id> <declared bytes> <first 16 hex of the package SHA-384>"
 * A memo from 1a43d1e carries only the raw pay hash; it is a claim of the full cap with no package.
 */
import { VAULT_DESK_COPY_MAX } from "./vault-core.mjs";

export const VAULT_MEMO_PREFIX = "qv-vault ";

/**
 * @typedef {{ pay: string, bytes: number, sha16: string, fileId: string, at: number, legacy: boolean, raw?: string }} Claim
 * A legacy claim keeps its raw hash in `raw` once the server resolves `pay` to the canonical tx id.
 */

/**
 * @param {string} payTx
 * @param {number} bytes
 * @param {string} packSha
 */
export function vaultClaimMemo(payTx, bytes, packSha) {
  return `${VAULT_MEMO_PREFIX}${payTx} ${bytes} ${packSha.slice(0, 16)}`.slice(0, 100);
}

/**
 * @param {string} memo
 * @param {string} fileId
 * @param {number} at
 * @returns {Claim | null}
 */
export function parseClaimMemo(memo, fileId, at) {
  if (!memo.startsWith(VAULT_MEMO_PREFIX)) return null;
  const parts = memo.slice(VAULT_MEMO_PREFIX.length).trim().split(/\s+/);
  const pay = (parts[0] ?? "").toLowerCase();
  if (!pay) return null;
  if (parts.length >= 3 && /^\d+$/.test(parts[1]) && /^[0-9a-f]{16}$/.test(parts[2])) {
    return { pay, bytes: Number(parts[1]), sha16: parts[2], fileId, at, legacy: false };
  }
  return { pay, bytes: VAULT_DESK_COPY_MAX, sha16: "", fileId, at, legacy: true };
}

/**
 * The claim decision at begin, without I/O.
 * @param {Claim[]} claims
 * @param {{ payTx: string, payHash: string, packSha: string, bytes: number }} input
 * @returns {{ kind: "new" } | { kind: "resume", fileId: string } | { kind: "taken", fileId: string, legacy: boolean }}
 */
export function claimDecision(claims, input) {
  const payTx = input.payTx.toLowerCase();
  const raw = input.payHash.toLowerCase();
  const rawOk = raw !== "" && raw !== "account";
  const prior = claims.find((c) => c.pay === payTx || (rawOk && (c.pay === raw || c.raw === raw)));
  if (!prior) return { kind: "new" };
  if (!prior.legacy && prior.sha16 === input.packSha.slice(0, 16) && prior.bytes === input.bytes) return { kind: "resume", fileId: prior.fileId };
  return { kind: "taken", fileId: prior.fileId, legacy: prior.legacy };
}
