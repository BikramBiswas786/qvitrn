/**
 * Five separations for one Midnight epoch.
 * The current Compact check is bindHash: SHA-256 of three exact 32-byte fields
 * (domain, file hash, statement). commit(digest) is historical. It stored the
 * 32 bytes the caller passed, which were SHA-256 of the whole public seal JSON.
 */
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { COMMITMENT_SHA256 } from "./commitment.mjs";

export const LAYERS_VERSION = "qvitrn/midnight-layers@1";
const STATEMENT = /^[0-9a-f]{64}$/;

/** @param {unknown} value */
export function isEpochStatement(value) {
  return STATEMENT.test(String(value || "").toLowerCase());
}

/** Exact file bytes whose SHA-256 is the historical commit(digest) value. */
/** @param {object} seal */
export function sealFileText(seal) {
  return JSON.stringify(seal);
}

/**
 * SHA-256 of the whole public seal JSON.
 * @param {{ statement?: string }} seal
 */
export function compactCommitDigest(seal) {
  const statement = String(seal?.statement || "").toLowerCase();
  if (!isEpochStatement(statement)) throw new Error("epoch statement must be 32 bytes");
  return bytesToHex(sha256(new TextEncoder().encode(sealFileText(seal))));
}

/**
 * @param {{ statement?: string; message?: string; mlDsa65?: { verified?: boolean }; slhDsaSha2_128s?: { verified?: boolean }; wots?: { verified?: boolean } }} seal
 * @param {{ address?: string; amountRaw?: string; tx?: string; block?: number | null }} [extra]
 */
export function fiveLayers(seal, extra = {}) {
  const statement = String(seal?.statement || "").toLowerCase();
  if (!isEpochStatement(statement)) throw new Error("epoch statement must be 32 bytes");
  const digest = compactCommitDigest(seal);
  const message = new TextEncoder().encode(String(seal.message || ""));
  return {
    v: LAYERS_VERSION,
    statement,
    sealJsonSha256: digest,
    legacySentenceDigest: COMMITMENT_SHA256,
    browserSigns: {
      role: "What the browser signs",
      messageSha256: bytesToHex(sha256(message)),
      mlDsa65: seal.mlDsa65?.verified === true,
      slhDsaSha2_128s: seal.slhDsaSha2_128s?.verified === true,
      note: "Fresh ML-DSA-65 and SLH-DSA-SHA2-128s signatures over the message. The ML-KEM secret stays in the tab.",
    },
    applicationVerifies: {
      role: "What the application verifies",
      statementMatches: true,
      wots: seal.wots?.verified === true,
      note: "Recompute qvitrn/midnight-epoch@1 with length-prefixed message, both public keys, both signatures, the KEM public key, and the ciphertext. Reject if either signature or the hash chain fails. That check is the statement field. It is not the value the contract stores.",
    },
    compactCommits: {
      role: "What the Compact contract commits to",
      entry: "bindHash",
      digest,
      statement,
      writtenToLegacyCell: false,
      preimage: "SHA-256 of JSON.stringify(this public seal). UTF-8. No extra space. No trailing newline. The whole seal JSON, not the statement field alone.",
      note: "The current check is bindHash. It recomputes SHA-256 of the domain, this file hash, and the statement. commit(digest) is historical: it stored these 32 bytes and did not check signatures.",
    },
    walletAuthorizes: {
      role: "What the wallet authorizes",
      address: extra.address || "",
      amountRaw: extra.amountRaw || "",
      tx: extra.tx || "",
      note: "The wallet signs one unshielded tNIGHT self-transfer and pays DUST. It does not see the signature secrets and it does not check the seal.",
    },
    ledgerRecords: {
      role: "What the public Preview ledger records",
      tx: extra.tx || "",
      block: extra.block ?? null,
      statementInsideExtrinsic: false,
      note: "The indexer lists the transfer or the commit call. The seal JSON is not inside the extrinsic. The public binding is SHA-256 of the downloaded seal file.",
    },
  };
}
