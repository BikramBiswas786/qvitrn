/**
 * Check that a personal_sign signature was made by the ECDSA key of a Hedera
 * testnet account, using the public mirror node. TESTNET ONLY.
 */
import { secp256k1 } from "@noble/curves/secp256k1.js";
import { keccak_256 } from "@noble/hashes/sha3.js";
import { HEDERA_MIRROR, isAccountId } from "./config.mjs";

/** @param {Uint8Array} bytes */
function hexOf(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** @param {string} hex */
function bytesOf(hex) {
  const raw = String(hex || "").replace(/^0x/, "");
  if (raw.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(raw)) return null;
  return Uint8Array.from(raw.match(/../g) ?? [], (b) => Number.parseInt(b, 16));
}

/** @param {string} message */
export function personalSignHash(message) {
  const body = new TextEncoder().encode(message);
  const prefix = new TextEncoder().encode(`\u0019Ethereum Signed Message:\n${body.length}`);
  const all = new Uint8Array(prefix.length + body.length);
  all.set(prefix, 0);
  all.set(body, prefix.length);
  return keccak_256(all);
}

/** @param {Uint8Array} uncompressed */
function addressOfPoint(uncompressed) {
  return `0x${hexOf(keccak_256(uncompressed.slice(1)).slice(-20))}`;
}

/** @param {string} message @param {string} signatureHex @returns {string | null} */
export function recoverSigner(message, signatureHex) {
  const bytes = bytesOf(signatureHex);
  if (!bytes || bytes.length !== 65) return null;
  let bit = bytes[64];
  if (bit >= 27) bit -= 27;
  if (bit !== 0 && bit !== 1) return null;
  try {
    const sig = secp256k1.Signature.fromCompact(bytes.slice(0, 64)).addRecoveryBit(bit);
    return addressOfPoint(sig.recoverPublicKey(personalSignHash(message)).toRawBytes(false));
  } catch {
    return null;
  }
}

/** @param {string} compressedHex @returns {string | null} */
export function addressOfCompressedKey(compressedHex) {
  const bytes = bytesOf(compressedHex);
  if (!bytes || bytes.length !== 33) return null;
  try {
    return addressOfPoint(secp256k1.ProjectivePoint.fromHex(hexOf(bytes)).toRawBytes(false));
  } catch {
    return null;
  }
}

/**
 * @param {{ accountId: string, message: string, signatureHex: string, fetchImpl?: typeof fetch }} input
 * @returns {Promise<{ ok: true, address: string } | { ok: false, detail: string }>}
 */
export async function verifyAccountSignature({ accountId, message, signatureHex, fetchImpl = fetch }) {
  if (!isAccountId(accountId)) return { ok: false, detail: "Account id looks like 0.0.123." };
  const recovered = recoverSigner(message, signatureHex);
  if (!recovered) return { ok: false, detail: "The signature is not a 65-byte secp256k1 signature." };
  /** @type {{ key?: { _type?: string, key?: string } | null, evm_address?: string, deleted?: boolean }} */
  let body;
  try {
    const response = await fetchImpl(`${HEDERA_MIRROR}/api/v1/accounts/${accountId}`, { signal: AbortSignal.timeout(8000) });
    if (!response.ok) return { ok: false, detail: "That account is not on Hedera testnet." };
    body = await response.json();
  } catch {
    return { ok: false, detail: "The mirror node did not answer." };
  }
  if (body.deleted) return { ok: false, detail: "That account is deleted." };
  if (!body.key && typeof body.evm_address === "string" && /^0x[0-9a-fA-F]{40}$/.test(body.evm_address)) {
    return body.evm_address.toLowerCase() === recovered ? { ok: true, address: recovered } : { ok: false, detail: "The signature does not match this account." };
  }
  if (body.key?._type !== "ECDSA_SECP256K1" || typeof body.key.key !== "string") {
    return { ok: false, detail: "Only ECDSA (secp256k1) Hedera accounts can open a live-write session." };
  }
  const expected = addressOfCompressedKey(body.key.key);
  if (!expected || expected !== recovered) return { ok: false, detail: "The signature does not match this account's key." };
  return { ok: true, address: expected };
}
