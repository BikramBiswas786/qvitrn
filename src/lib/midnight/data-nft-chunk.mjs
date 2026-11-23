/**
 * Local chunk plan for a proposed on-chain Data NFT. This does not write to Midnight.
 * 1 MiB here means the ciphertext payload, not the original plaintext.
 * A chunk of this size is a design choice. It is not a measured on-chain fit.
 */
import { sha384 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";

export const CIPHERTEXT_LIMIT = 1_048_576;
export const CHUNK_SIZE = 32_768;
export const SCHEMA = "qv-data-nft@0";

function sha384Hex(bytes) {
  return bytesToHex(sha384(bytes));
}

/**
 * @param {Uint8Array} ciphertext
 * @param {string} objectId
 */
export function planChunks(ciphertext, objectId) {
  if (!(ciphertext instanceof Uint8Array) || ciphertext.length < 1) throw new Error("Ciphertext is empty.");
  if (ciphertext.length > CIPHERTEXT_LIMIT) throw new Error(`Ciphertext is ${ciphertext.length} bytes. The limit is ${CIPHERTEXT_LIMIT} bytes of ciphertext, not plaintext.`);
  if (!/^[0-9a-f]{32}$/.test(objectId)) throw new Error("Object id must be 16 random bytes in hex.");
  const count = Math.ceil(ciphertext.length / CHUNK_SIZE);
  const chunks = [];
  for (let index = 0; index < count; index += 1) {
    const start = index * CHUNK_SIZE;
    const slice = ciphertext.subarray(start, start + CHUNK_SIZE);
    chunks.push({
      schema: SCHEMA,
      objectId,
      index,
      count,
      total: ciphertext.length,
      bytes: slice,
      chunkSha384: sha384Hex(slice),
    });
  }
  return { schema: SCHEMA, objectId, count, total: ciphertext.length, wholeSha384: sha384Hex(ciphertext), chunks };
}

/**
 * Rebuild ciphertext only when every chunk is present, in order, and the whole commitment matches.
 * A failure returns no bytes.
 * @param {Array<{ schema?: string, objectId?: string, index?: number, count?: number, total?: number, bytes?: Uint8Array, chunkSha384?: string }>} chunks
 * @param {{ objectId: string, count: number, total: number, wholeSha384: string }} expected
 */
export function assembleChunks(chunks, expected) {
  if (!Array.isArray(chunks) || chunks.length !== expected.count) return { ok: false, detail: "Chunk count does not match. Nothing was reconstructed." };
  const seen = new Set();
  const ordered = new Array(expected.count);
  for (const chunk of chunks) {
    if (chunk.schema !== SCHEMA) return { ok: false, detail: "Unknown format. Nothing was reconstructed." };
    if (chunk.objectId !== expected.objectId) return { ok: false, detail: "Wrong object. Nothing was reconstructed." };
    if (!Number.isInteger(chunk.index) || chunk.index < 0 || chunk.index >= expected.count) return { ok: false, detail: "Wrong index. Nothing was reconstructed." };
    if (chunk.count !== expected.count || chunk.total !== expected.total) return { ok: false, detail: "Declared length does not match. Nothing was reconstructed." };
    if (seen.has(chunk.index)) return { ok: false, detail: "Duplicate chunk. Nothing was reconstructed." };
    if (!(chunk.bytes instanceof Uint8Array)) return { ok: false, detail: "Chunk bytes are missing. Nothing was reconstructed." };
    if (sha384Hex(chunk.bytes) !== chunk.chunkSha384) return { ok: false, detail: "Chunk commitment does not match. Nothing was reconstructed." };
    seen.add(chunk.index);
    ordered[chunk.index] = chunk.bytes;
  }
  for (let i = 0; i < expected.count; i += 1) if (!ordered[i]) return { ok: false, detail: "A chunk is missing. Nothing was reconstructed." };
  const total = ordered.reduce((n, part) => n + part.length, 0);
  if (total !== expected.total) return { ok: false, detail: "Total length does not match. Nothing was reconstructed." };
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of ordered) {
    out.set(part, offset);
    offset += part.length;
  }
  if (sha384Hex(out) !== expected.wholeSha384) return { ok: false, detail: "Whole commitment does not match. Nothing was reconstructed." };
  return { ok: true, bytes: out };
}
