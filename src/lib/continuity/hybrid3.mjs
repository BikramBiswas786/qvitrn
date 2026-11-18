// @ts-nocheck
/**
 * qv-triple-hybrid@1
 * ML-KEM-1024+P-384 (noble preset) and X25519.
 * KEK material is HKDF-SHA-384 over both shared secrets.
 * Salt is SHA-384 of both ciphertexts.
 * Not vault@2 hybridAesKey. Not a claim of an X-Wing proof.
 * A flipped half must not reproduce the same shared secret.
 */
import { x25519 } from "@noble/curves/ed25519.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha384 } from "@noble/hashes/sha2.js";
import { ml_kem1024_p384 } from "@noble/post-quantum/hybrid.js";

const ML_PK = 1665;
const ML_SK = 32;
const ML_CT = 1665;
const X = 32;

export const HYBRID_ID = "qv-triple-hybrid@1";
export const PUBLIC_KEY_BYTES = ML_PK + X;
export const SECRET_KEY_BYTES = ML_SK + X;
export const CIPHERTEXT_BYTES = ML_CT + X;

const te = new TextEncoder();

/** @param {unknown} [parts] */
function concat(parts) {
  const out = new Uint8Array(parts.reduce(/** @param {unknown} [n] @param {any} [part] */ (n, part) => n + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

/** @param {any} [left] @param {any} [right] */
function same(left, right) {
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i += 1) diff |= left[i] ^ right[i];
  return diff === 0;
}

/** @param {any} [mlSs] @param {any} [xSs] @param {any} [mlCt] @param {any} [xCt] */
function combine(mlSs, xSs, mlCt, xCt) {
  const salt = sha384(concat([mlCt, xCt]));
  return hkdf(sha384, concat([mlSs, xSs]), salt, te.encode("qv-triple-hybrid@1"), 32);
}

function x25519Keypair() {
  // The app lockfile is @noble/curves 1.9.1, which has no x25519.keygen.
  // 2.x added keygen. Both versions have getPublicKey and getSharedSecret.
  const x = /** @type {any} */ (x25519); // 1.9.1 types have no keygen; 2.x does
  if (typeof x.keygen === "function") return x.keygen();
  const secretKey = x25519.utils.randomPrivateKey();
  return { secretKey, publicKey: x25519.getPublicKey(secretKey) };
}

export function hybridKeygen() {
  const ml = ml_kem1024_p384.keygen();
  const x = x25519Keypair();
  if (ml.publicKey.length !== ML_PK || ml.secretKey.length !== ML_SK) throw new Error("unexpected ML-KEM-1024+P-384 key length");
  if (x.publicKey.length !== X || x.secretKey.length !== X) throw new Error("unexpected X25519 key length");
  return { publicKey: concat([ml.publicKey, x.publicKey]), secretKey: concat([ml.secretKey, x.secretKey]) };
}

/** @param {any} [publicKey] */
export function hybridEncapsulate(publicKey) {
  if (publicKey.length !== PUBLIC_KEY_BYTES) throw new Error("hybrid public key length");
  const ml = ml_kem1024_p384.encapsulate(publicKey.subarray(0, ML_PK));
  const xPk = publicKey.subarray(ML_PK);
  const eph = x25519Keypair();
  const xSs = x25519.getSharedSecret(eph.secretKey, xPk);
  if (ml.cipherText.length !== ML_CT || eph.publicKey.length !== X) throw new Error("unexpected hybrid ciphertext length");
  const cipherText = concat([ml.cipherText, eph.publicKey]);
  return { cipherText, sharedSecret: combine(ml.sharedSecret, xSs, ml.cipherText, eph.publicKey) };
}

/** @param {any} [cipherText] @param {any} [secretKey] */
export function hybridDecapsulate(cipherText, secretKey) {
  if (cipherText.length !== CIPHERTEXT_BYTES || secretKey.length !== SECRET_KEY_BYTES) throw new Error("hybrid secret length");
  const mlCt = cipherText.subarray(0, ML_CT);
  const xCt = cipherText.subarray(ML_CT);
  const mlSs = ml_kem1024_p384.decapsulate(mlCt, secretKey.subarray(0, ML_SK));
  const xSs = x25519.getSharedSecret(secretKey.subarray(ML_SK), xCt);
  return combine(mlSs, xSs, mlCt, xCt);
}

export function hybridSelfCheck() {
  const keys = hybridKeygen();
  const enc = hybridEncapsulate(keys.publicKey);
  const opened = hybridDecapsulate(enc.cipherText, keys.secretKey);
  const flippedX = new Uint8Array(enc.cipherText);
  flippedX[flippedX.length - 1] ^= 1;
  const flippedMl = new Uint8Array(enc.cipherText);
  flippedMl[0] ^= 1;
  let xSame = true;
  let mlSame = true;
  try {
    xSame = same(hybridDecapsulate(flippedX, keys.secretKey), enc.sharedSecret);
  } catch {
    xSame = false;
  }
  try {
    mlSame = same(hybridDecapsulate(flippedMl, keys.secretKey), enc.sharedSecret);
  } catch {
    mlSame = false;
  }
  return { ok: same(opened, enc.sharedSecret) && !xSame && !mlSame, roundTrip: same(opened, enc.sharedSecret), x25519HalfRejected: !xSame, kemHalfRejected: !mlSame };
}
