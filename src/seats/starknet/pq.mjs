/**
 * ML-DSA-65 for the Starknet seat. The secret key is made and kept in the browser.
 * The server only ever sees the public key and the signature.
 */
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { bytesToHex, hexToBytes } from "@noble/hashes/utils.js";
import { signingMessage, sha256OfHex } from "./statement.mjs";

export const PQ_ALGORITHM = "ML-DSA-65";
export const PUBLIC_KEY_BYTES = 1952;
export const SIGNATURE_BYTES = 3309;

/** @param {Uint8Array} [seed] */
export function newKeyPair(seed) {
  const keys = ml_dsa65.keygen(seed);
  return { publicKey: bytesToHex(keys.publicKey), secretKey: bytesToHex(keys.secretKey) };
}

/**
 * @param {string} secretKeyHex
 * @param {{ digest: string, label: string, deskId: string }} input
 */
export function signRecord(secretKeyHex, input) {
  return bytesToHex(ml_dsa65.sign(signingMessage(input), hexToBytes(secretKeyHex)));
}

/**
 * @param {string} publicKeyHex
 * @param {string} signatureHex
 * @param {{ digest: string, label: string, deskId: string }} input
 */
export function verifyRecord(publicKeyHex, signatureHex, input) {
  const pk = String(publicKeyHex || "").toLowerCase();
  const sig = String(signatureHex || "").toLowerCase();
  if (!/^[0-9a-f]+$/.test(pk) || pk.length !== PUBLIC_KEY_BYTES * 2) return false;
  if (!/^[0-9a-f]+$/.test(sig) || sig.length !== SIGNATURE_BYTES * 2) return false;
  try {
    return ml_dsa65.verify(hexToBytes(sig), signingMessage(input), hexToBytes(pk)) === true;
  } catch {
    return false;
  }
}

/** sha256 of the public key bytes, hex. @param {string} publicKeyHex */
export function keyFingerprint(publicKeyHex) {
  return sha256OfHex(String(publicKeyHex || "").toLowerCase());
}
