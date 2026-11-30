/**
 * On-chain marketplace preparation for the Compact contract in contracts/marketplace.compact.
 * Uses existing client-side seal (dataset-seal.mjs) and chunk planner (data-nft-chunk.mjs).
 * Keys and phrases never leave the browser.
 * Does not destroy or replace the current receipt / localWrap / data-cell flows.
 *
 * After compiling marketplace.compact, wire the generated TS API here and call via Lace submitTransaction.
 */

import { planChunks } from "./data-nft-chunk.mjs";
import { sealTo, generateDeskKeys } from "./dataset-seal.mjs";

export async function prepareMintPayload(fileBytes, title, mimeType, recipientKemPk) {
  const objectId = crypto.getRandomValues(new Uint8Array(16));
  const objectIdHex = [...objectId].map(b => b.toString(16).padStart(2, "0")).join("");
  const sealed = sealTo(fileBytes, recipientKemPk, objectIdHex);
  const ciphertext = new TextEncoder().encode(
    JSON.stringify({
      kem: sealed.kemCiphertextHex,
      nonce: sealed.aesNonceHex,
      aes: sealed.aesCiphertextHex,
    })
  );
  const plan = planChunks(ciphertext, objectIdHex);
  return {
    tokenId: BigInt("0x" + objectIdHex.slice(0, 16)),
    dataCommitment: plan.wholeSha384,
    mime: mimeType || "application/octet-stream",
    title: title || "untitled",
    numChunks: plan.count,
    chunks: plan.chunks.map(c => ({ index: c.index, hash: c.chunkSha384 })),
    objectId: objectIdHex,
    sealed,
  };
}

export function prepareList(tokenId, price) {
  return { tokenId, price: BigInt(price) };
}

export function prepareBuy(tokenId, payment) {
  return { tokenId, payment: BigInt(payment) };
}

// After contract is compiled and deployed on Preview:
// import { Marketplace } from "../../managed/marketplace";
// then use providers + deployContract / callTx from @midnight-ntwrk/midnight-js-contracts
