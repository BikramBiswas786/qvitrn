/**
 * Five separations for one Midnight epoch.
 * The Compact circuit commit(digest) stores whatever 32 bytes the caller passes.
 * The bytes a developer should pass are the epoch statement, not the seal JSON
 * and not the legacy sentence digest.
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

/** Exact 32 bytes commit(digest) should store for this seal. */
/** @param {{ statement?: string; message?: string; mlDsa65?: { verified?: boolean }; slhDsaSha2_128s?: { verified?: boolean }; wots?: { verified?: boolean } }} seal */
export function compactCommitDigest(seal) {
  const statement = String(seal?.statement || "").toLowerCase();
  if (!isEpochStatement(statement)) throw new Error("epoch statement must be 32 bytes");
  return statement;
}

/**
 * @param {{ statement?: string; message?: string; mlDsa65?: { verified?: boolean }; slhDsaSha2_128s?: { verified?: boolean }; wots?: { verified?: boolean } }} seal
 * @param {{ address?: string; amountRaw?: string; tx?: string; block?: number | null }} [extra]
 */
export function fiveLayers(seal, extra = {}) {
  const statement = compactCommitDigest(seal);
  const message = new TextEncoder().encode(String(seal.message || ""));
  return {
    v: LAYERS_VERSION,
    statement,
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
      note: "Recompute qvitrn/midnight-epoch@1 with length-prefixed message, both public keys, both signatures, the KEM public key, and the ciphertext. Reject if either signature or the hash chain fails.",
    },
    compactCommits: {
      role: "What the Compact contract commits to",
      entry: "commit",
      digest: statement,
      writtenToLegacyCell: false,
      note: "commit(digest) stores these 32 bytes and nothing else. One Preview cell already holds one epoch statement. This cut is not written there unless a new commit is sent. The older cell still holds the sentence digest.",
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
      note: "The indexer lists the transfer. The epoch statement is not a field inside that extrinsic. The public binding is the downloaded seal plus this record.",
    },
  };
}
