/**
 * Full on-chain marketplace wiring for contracts/marketplace.compact.
 * Storage modes selectable by the user:
 * - "ledger-chunks": full chunk bytes on ledger (via storeChunkBytes) + hashes
 * - "hybrid": dataCommitment on ledger + data-cell id (existing /api anchor path)
 * - "commitment": dataCommitment only
 *
 * Keys and phrases never leave the browser.
 * Does not replace localWrap, receipt, or existing data-cell paths.
 */

import { planChunks } from "./data-nft-chunk.mjs";
import { sealTo } from "./dataset-seal.mjs";

export const STORAGE_MODES = {
  commitment: 0,
  hybrid: 1,
  "ledger-chunks": 2,
};

export async function prepareMintPayload(fileBytes, title, mimeType, recipientKemPk, mode = "hybrid") {
  const objectId = crypto.getRandomValues(new Uint8Array(16));
  const objectIdHex = [...objectId].map((b) => b.toString(16).padStart(2, "0")).join("");
  const sealed = sealTo(fileBytes, recipientKemPk, objectIdHex);
  const ciphertext = new TextEncoder().encode(
    JSON.stringify({
      kem: sealed.kemCiphertextHex,
      nonce: sealed.aesNonceHex,
      aes: sealed.aesCiphertextHex,
    }),
  );
  const plan = planChunks(ciphertext, objectIdHex);
  const storageMode = STORAGE_MODES[mode] ?? STORAGE_MODES.hybrid;
  return {
    tokenId: BigInt("0x" + objectIdHex.slice(0, 16)),
    dataCommitment: plan.wholeSha384,
    mime: mimeType || "application/octet-stream",
    title: title || "untitled",
    numChunks: plan.count,
    storageMode,
    mode,
    chunks: plan.chunks.map((c) => ({
      index: c.index,
      hash: c.chunkSha384,
      bytes: c.bytes, // for ledger-chunks path
    })),
    objectId: objectIdHex,
    sealed,
    wholeSha384: plan.wholeSha384,
  };
}

export function prepareList(tokenId, price) {
  return { tokenId, price: BigInt(price) };
}

export function prepareBuy(tokenId, payment) {
  return { tokenId, payment: BigInt(payment) };
}

/**
 * Hybrid path: after mint, call existing data-cell anchor and then setDataCell on the contract.
 * Ledger-chunks path: call storeChunkBytes for each chunk (respect 32KiB).
 * Commitment path: mint is sufficient.
 */
export function modeInstructions(mode) {
  if (mode === "ledger-chunks") {
    return "After mint, call storeChunkBytes for each chunk. Full ciphertext visible on ledger to node operators.";
  }
  if (mode === "hybrid") {
    return "After mint, post ciphertext to data cell (existing anchor), then call setDataCell with the cell id.";
  }
  return "Mint with dataCommitment only. Ciphertext stays local or in optional data cell.";
}
