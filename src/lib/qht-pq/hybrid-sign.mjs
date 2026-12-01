import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { ed25519 } from "@noble/curves/ed25519.js";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { canonicalJson } from "./canonical.mjs";
import { CONTEXT, generateSigningKey, intentMessage, signIntent, verifySignature } from "./protocol.mjs";

const DOMAIN = new TextEncoder().encode("QHT-PQ-1\0");

function objectMessage(value) {
  const body = new TextEncoder().encode(canonicalJson(value));
  const message = new Uint8Array(DOMAIN.length + body.length);
  message.set(DOMAIN, 0);
  message.set(body, DOMAIN.length);
  return message;
}

/** Institutional owner: ML-DSA-65 and Ed25519. Both signatures are required. */
export function generateHybridOwner(pqSeed) {
  const pq = generateSigningKey(pqSeed);
  const secretKey = ed25519.utils.randomSecretKey();
  const publicKey = ed25519.getPublicKey(secretKey);
  return {
    pq,
    classic: {
      algorithm: "Ed25519",
      secretKey,
      publicKey,
      keyId: `qht:ed25519:${bytesToHex(sha256(publicKey))}`,
    },
  };
}

export function signHybrid(intent, owner) {
  const message = intentMessage(intent);
  return {
    mlDsa: signIntent(intent, owner.pq.secretKey),
    ed25519: ed25519.sign(message, owner.classic.secretKey),
  };
}

/** Sign a recovery object. Same domain and context. Does not use the token-intent field list. */
export function signHybridObject(value, owner) {
  const message = objectMessage(value);
  return {
    mlDsa: ml_dsa65.sign(message, owner.pq.secretKey, { context: CONTEXT }),
    ed25519: ed25519.sign(message, owner.classic.secretKey),
  };
}

function both(message, signatures, publicKeys) {
  if (!signatures?.mlDsa || !signatures?.ed25519) return false;
  if (!publicKeys?.mlDsa || !publicKeys?.ed25519) return false;
  let pqOk = false;
  let classicOk = false;
  try {
    pqOk = ml_dsa65.verify(signatures.mlDsa, message, publicKeys.mlDsa, { context: CONTEXT });
  } catch {
    pqOk = false;
  }
  try {
    classicOk = ed25519.verify(signatures.ed25519, message, publicKeys.ed25519);
  } catch {
    classicOk = false;
  }
  return pqOk && classicOk;
}

/** Returns true only when both signatures verify over the same intent bytes. */
export function verifyHybrid(intent, signatures, publicKeys) {
  try {
    if (!verifySignature(intent, signatures.mlDsa, publicKeys.mlDsa)) return false;
  } catch {
    return false;
  }
  return both(intentMessage(intent), { ...signatures, mlDsa: signatures.mlDsa }, publicKeys) && true
    ? ed25519.verify(signatures.ed25519, intentMessage(intent), publicKeys.ed25519)
    : false;
}

export function verifyHybridObject(value, signatures, publicKeys) {
  return both(objectMessage(value), signatures, publicKeys);
}

export function hybridPublicKeys(owner) {
  return { mlDsa: owner.pq.publicKey, ed25519: owner.classic.publicKey };
}