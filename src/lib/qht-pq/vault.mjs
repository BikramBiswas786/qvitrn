import { gcm } from "@noble/ciphers/aes.js";
import { randomBytes } from "@noble/ciphers/utils.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha256, sha384 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { x25519 } from "@noble/curves/ed25519.js";
import { ml_kem768 } from "@noble/post-quantum/ml-kem.js";
import { canonicalJson } from "./canonical.mjs";
import { hybridDecapsulate, hybridMasterKey } from "./hybrid.mjs";

const CHUNK = 64 * 1024;

function chunkKey(master, index) {
  const info = new TextEncoder().encode(`qht-pq-1:chunk:${index}`);
  return hkdf(sha384, master, new Uint8Array(0), info, 32);
}

function aadBytes(header, index) {
  return new TextEncoder().encode(canonicalJson({
    protocol: "qht-pq-1",
    version: 1,
    profile: "hybrid-aes-256-gcm",
    chain_id: header.chainId,
    contract: header.contract,
    token_id: header.tokenId,
    chunk_index: index,
    chunk_count: header.chunkCount,
  }));
}

function nonceFor(prefix, index) {
  const nonce = new Uint8Array(12);
  nonce.set(prefix, 0);
  const view = new DataView(nonce.buffer);
  view.setUint32(4, Math.floor(index / 0x100000000));
  view.setUint32(8, index >>> 0);
  return nonce;
}

/**
 * Seal an artifact for one recipient.
 * The content key is the hybrid master key (ML-KEM-768 and X25519).
 * Each chunk uses a unique nonce (4 random bytes + counter) and AES-256-GCM.
 * Associated data binds chain, contract, token, and chunk index.
 */
export function sealArtifact({ plaintext, tokenId, chainId, contract, recipientKemPublic, recipientX25519Public }) {
  if (!(plaintext instanceof Uint8Array)) throw new Error("plaintext bytes required");
  const encapsulated = ml_kem768.encapsulate(recipientKemPublic);
  const ephemeralSecret = x25519.utils.randomSecretKey();
  const ephemeralPublic = x25519.getPublicKey(ephemeralSecret);
  const classicShared = x25519.getSharedSecret(ephemeralSecret, recipientX25519Public);
  const keyIds = `${bytesToHex(sha256(recipientKemPublic))}:${bytesToHex(sha256(recipientX25519Public))}`;
  const master = hybridMasterKey({
    pqSharedSecret: encapsulated.sharedSecret,
    classicSharedSecret: classicShared,
    chainId,
    contract,
    keyIds,
  });
  const chunkCount = Math.max(1, Math.ceil(plaintext.length / CHUNK));
  const prefix = randomBytes(4);
  const header = { chainId, contract, tokenId, chunkCount };
  const chunks = [];
  for (let index = 0; index < chunkCount; index += 1) {
    const slice = plaintext.subarray(index * CHUNK, Math.min(plaintext.length, (index + 1) * CHUNK));
    const nonce = nonceFor(prefix, index);
    const body = gcm(chunkKey(master, index), nonce, aadBytes(header, index)).encrypt(slice);
    chunks.push({ index, nonce: bytesToHex(nonce), body: bytesToHex(body) });
  }
  return {
    protocol: "qht-pq-1",
    version: 1,
    profile: "hybrid-aes-256-gcm",
    chainId,
    contract,
    tokenId,
    kemCipherText: bytesToHex(encapsulated.cipherText),
    x25519EphemeralPublic: bytesToHex(ephemeralPublic),
    noncePrefix: bytesToHex(prefix),
    chunkCount,
    chunks,
  };
}

export function openArtifact({ pkg, recipientKemSecret, recipientX25519Secret, recipientKemPublic, recipientX25519Public }) {
  const kemCipherText = hex(pkg.kemCipherText);
  const ephemeralPublic = hex(pkg.x25519EphemeralPublic);
  const { pqSharedSecret, classicSharedSecret } = hybridDecapsulate(
    kemCipherText,
    recipientKemSecret,
    ephemeralPublic,
    recipientX25519Secret,
  );
  const keyIds = `${bytesToHex(sha256(recipientKemPublic))}:${bytesToHex(sha256(recipientX25519Public))}`;
  const master = hybridMasterKey({
    pqSharedSecret,
    classicSharedSecret,
    chainId: pkg.chainId,
    contract: pkg.contract,
    keyIds,
  });
  if (!Array.isArray(pkg.chunks) || pkg.chunks.length !== pkg.chunkCount) throw new Error("chunks");
  const parts = [];
  const seen = new Set();
  for (const chunk of pkg.chunks) {
    if (seen.has(chunk.index)) throw new Error("duplicate chunk");
    seen.add(chunk.index);
    if (chunk.index < 0 || chunk.index >= pkg.chunkCount) throw new Error("chunk index");
    const header = { chainId: pkg.chainId, contract: pkg.contract, tokenId: pkg.tokenId, chunkCount: pkg.chunkCount };
    const body = gcm(chunkKey(master, chunk.index), hex(chunk.nonce), aadBytes(header, chunk.index)).decrypt(hex(chunk.body));
    parts[chunk.index] = body;
  }
  for (let i = 0; i < pkg.chunkCount; i += 1) if (!parts[i]) throw new Error("missing chunk");
  const total = parts.reduce((n, part) => n + part.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function hex(value) {
  const bytes = new Uint8Array(value.length / 2);
  for (let i = 0; i < bytes.length; i += 1) bytes[i] = Number.parseInt(value.slice(i * 2, i * 2 + 2), 16);
  return bytes;
}
