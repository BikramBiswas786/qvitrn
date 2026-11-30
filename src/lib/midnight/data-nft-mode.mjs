/**
 * How a data NFT is held. The phrase and the file never leave the browser.
 * This module does not talk to Midnight and does not replace qzip or the seal page.
 *
 * 0 seal     — commitment only. Current path. Portable with the 32-word phrase.
 * 1 hybrid   — commitment plus a chunk plan. Chunks stay local unless the user later anchors them.
 * 2 public   — same commitment, plus a Compact circuit that mints 1 unshielded unit (wallet-visible).
 * 3 shielded — same commitment, plus a shielded unit. Lace shows a shielded pill, not the file.
 */
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { planChunks } from "./data-nft-chunk.mjs";

export const MODES = [
  { id: 0, key: "seal", label: "Our way", detail: "Browser seal. Chain stores a commitment. Phrase opens it on any browser." },
  { id: 1, key: "hybrid", label: "Hybrid", detail: "Commitment plus chunk hashes. File bytes are not posted unless you later choose a cell." },
  { id: 2, key: "public", label: "Public token", detail: "Compact mints 1 unshielded unit to your Preview address. Lace can list that color. The file stays here." },
  { id: 3, key: "shielded", label: "Shielded token", detail: "Compact mints 1 shielded unit. The phrase still opens the file. The chain does not hold the phrase." },
];

export function modeById(id) {
  return MODES.find((row) => row.id === Number(id)) || MODES[0];
}

/** First 32 bytes of SHA-256(schema || sha384 hex). Fits the Compact Bytes<32> commitment. */
export function commitment32(plaintextSha384) {
  const hex = String(plaintextSha384 || "").trim().toLowerCase();
  if (!/^[0-9a-f]{96}$/.test(hex)) throw new Error("The document hash is not 48 bytes. Nothing was planned.");
  return bytesToHex(sha256(new TextEncoder().encode(`qv:dnft:file:v1:${hex}`)));
}

/**
 * @param {{ mode?: number, plaintextSha384: string, objectId: string, ciphertext?: Uint8Array }} input
 */
export function planHold(input) {
  const mode = modeById(input.mode);
  const commitment = commitment32(input.plaintextSha384);
  const plan = {
    schema: "qv-data-nft-mode@1",
    mode: mode.id,
    key: mode.key,
    commitment,
    chunkCount: 0,
    chunkRoot: "00".repeat(32),
    cells: "user-wallet-or-none",
    serverCell: false,
    phraseLeavesBrowser: false,
  };
  if (mode.id === 1) {
    if (!(input.ciphertext instanceof Uint8Array)) {
      throw new Error("Hybrid needs the ciphertext bytes in this browser. They are not uploaded.");
    }
    const chunks = planChunks(input.ciphertext, input.objectId);
    const root = sha256(new TextEncoder().encode(chunks.chunks.map((chunk) => chunk.chunkSha384).join("")));
    plan.chunkCount = chunks.count;
    plan.chunkRoot = bytesToHex(root);
    plan.wholeSha384 = chunks.wholeSha384;
  }
  return plan;
}

/**
 * After a sale the seller's browser seals a new copy to the buyer.
 * The new 32-word phrase is the buyer's. The previous phrase no longer matches that wrap.
 * Both phrases stay on the machines that created them.
 */
export function rotationRecord(objectId, generation, previousCommitment, nextCommitment) {
  if (!/^[0-9a-f]{32}$/.test(objectId)) throw new Error("Object id is not 16 bytes.");
  if (!Number.isInteger(generation) || generation < 1) throw new Error("Generation must advance from 1.");
  return {
    schema: "qv-data-nft-rotate@1",
    objectId,
    generation,
    previousCommitment,
    nextCommitment,
    phraseOnServer: false,
  };
}
