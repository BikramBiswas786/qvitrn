import { ed25519 } from "@noble/curves/ed25519.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";

const DOMAIN = new TextEncoder().encode("QVITRN-TOKEN-1\0");
const CONTEXT = new TextEncoder().encode("qvitrn-token-1");

function canonical(value) {
  if (value === null) return "null";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value)) throw new Error("integer");
    return String(value);
  }
  if (typeof value === "string") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => canonical(item)).join(",")}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(",")}}`;
}

export function canonicalBody(value) {
  return canonical(value);
}

export function keyIdOf(publicKey) {
  return `qvitrn:key:${bytesToHex(sha256(publicKey))}`;
}

export function messageOf(value) {
  const body = new TextEncoder().encode(canonical(value));
  const message = new Uint8Array(DOMAIN.length + body.length);
  message.set(DOMAIN, 0);
  message.set(body, DOMAIN.length);
  return message;
}

/** Deterministic keys for the public conformance vector. Not a wallet. */
export function conformanceOfficer() {
  const pq = ml_dsa65.keygen(sha256(new TextEncoder().encode("qvitrn-token-1/conformance-pq")));
  const secretKey = sha256(new TextEncoder().encode("qvitrn-token-1/conformance-ed25519"));
  return {
    keyId: keyIdOf(pq.publicKey),
    pq: { publicKey: pq.publicKey, secretKey: pq.secretKey },
    classic: { publicKey: ed25519.getPublicKey(secretKey), secretKey },
  };
}

/** One officer. Both keys are required. A word phrase is not accepted. */
export function createOfficer() {
  const pq = ml_dsa65.keygen();
  const secretKey = ed25519.utils.randomSecretKey();
  const publicKey = ed25519.getPublicKey(secretKey);
  return {
    keyId: keyIdOf(pq.publicKey),
    pq: { publicKey: pq.publicKey, secretKey: pq.secretKey },
    classic: { publicKey, secretKey },
  };
}

export function signToken(intent, officer) {
  const message = messageOf(intent);
  return {
    mlDsa: ml_dsa65.sign(message, officer.pq.secretKey, { context: CONTEXT }),
    ed25519: ed25519.sign(message, officer.classic.secretKey),
  };
}

export function verifyToken(intent, signatures, publicKeys) {
  if (!(publicKeys?.mlDsa instanceof Uint8Array) || publicKeys.mlDsa.length !== 1952) return false;
  if (!(publicKeys?.ed25519 instanceof Uint8Array) || publicKeys.ed25519.length !== 32) return false;
  if (!(signatures?.mlDsa instanceof Uint8Array) || signatures.mlDsa.length !== 3309) return false;
  if (!(signatures?.ed25519 instanceof Uint8Array) || signatures.ed25519.length !== 64) return false;
  try {
    if (!ml_dsa65.verify(signatures.mlDsa, messageOf(intent), publicKeys.mlDsa, { context: CONTEXT })) return false;
    return ed25519.verify(signatures.ed25519, messageOf(intent), publicKeys.ed25519);
  } catch {
    return false;
  }
}

export function publicKeysOf(officer) {
  return { mlDsa: officer.pq.publicKey, ed25519: officer.classic.publicKey };
}
