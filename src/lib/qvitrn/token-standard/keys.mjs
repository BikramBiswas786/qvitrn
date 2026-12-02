import { ed25519 } from "@noble/curves/ed25519.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";

const DOMAIN = new TextEncoder().encode("QVITRN-TOKEN-1\0");
const CONTEXT = new TextEncoder().encode("qvitrn-token-1");
const KEY_LABEL = new TextEncoder().encode("qvitrn/key@1\0");

export const ML_DSA_CONTEXT = CONTEXT;
export const ML_DSA_CONTEXT_BYTES = CONTEXT.length;

const PROFILES = {
  "qvitrn-nft-1": { domain: "QVITRN-NFT-1\0", context: "qvitrn-nft-1" },
  "qvitrn-sft-1": { domain: "QVITRN-SFT-1\0", context: "qvitrn-sft-1" },
  "qvitrn-data-1": { domain: "QVITRN-DATA-1\0", context: "qvitrn-data-1" },
};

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

/** Key id binds both public keys. An Ed25519 key that was not registered does not match. */
export function keyIdOf(mlDsa, edPublic) {
  if (!(mlDsa instanceof Uint8Array) || mlDsa.length !== 1952) throw new Error("ml-dsa key");
  if (!(edPublic instanceof Uint8Array) || edPublic.length !== 32) throw new Error("ed25519 key");
  const body = new Uint8Array(KEY_LABEL.length + mlDsa.length + edPublic.length);
  body.set(KEY_LABEL, 0);
  body.set(mlDsa, KEY_LABEL.length);
  body.set(edPublic, KEY_LABEL.length + mlDsa.length);
  return `qvitrn:key:${bytesToHex(sha256(body))}`;
}

function profileBytes(profile) {
  const found = PROFILES[profile];
  if (!found) throw new Error("profile");
  return {
    domain: new TextEncoder().encode(found.domain),
    context: new TextEncoder().encode(found.context),
  };
}

/** Key id for a non-fungible profile. The fungible key id is unchanged. */
export function profileKeyId(profile, mlDsa, edPublic) {
  if (!PROFILES[profile]) throw new Error("profile");
  if (!(mlDsa instanceof Uint8Array) || mlDsa.length !== 1952) throw new Error("ml-dsa key");
  if (!(edPublic instanceof Uint8Array) || edPublic.length !== 32) throw new Error("ed25519 key");
  const label = new TextEncoder().encode(`qvitrn/key@1/${profile}\0`);
  const body = new Uint8Array(label.length + mlDsa.length + edPublic.length);
  body.set(label, 0);
  body.set(mlDsa, label.length);
  body.set(edPublic, label.length + mlDsa.length);
  return `qvitrn:key:${bytesToHex(sha256(body))}`;
}

/** Same keys, a different key id. A fungible key id does not authorize an NFT. */
export function bindProfile(officer, profile) {
  return {
    ...officer,
    keyId: profileKeyId(profile, officer.pq.publicKey, officer.classic.publicKey),
  };
}

export function messageOf(value) {
  const body = new TextEncoder().encode(canonical(value));
  const message = new Uint8Array(DOMAIN.length + body.length);
  message.set(DOMAIN, 0);
  message.set(body, DOMAIN.length);
  return message;
}

function messageFor(value, domain) {
  const body = new TextEncoder().encode(canonical(value));
  const message = new Uint8Array(domain.length + body.length);
  message.set(domain, 0);
  message.set(body, domain.length);
  return message;
}

/** Deterministic keys for the public conformance vector. Not a wallet. */
export function conformanceOfficer() {
  const pq = ml_dsa65.keygen(sha256(new TextEncoder().encode("qvitrn-token-1/conformance-pq")));
  const secretKey = sha256(new TextEncoder().encode("qvitrn-token-1/conformance-ed25519"));
  const publicKey = ed25519.getPublicKey(secretKey);
  return {
    keyId: keyIdOf(pq.publicKey, publicKey),
    pq: { publicKey: pq.publicKey, secretKey: pq.secretKey },
    classic: { publicKey, secretKey },
  };
}

/** Second deterministic officer. Seed labels end in `-2`. Not a wallet. */
export function conformanceOfficer2() {
  const pq = ml_dsa65.keygen(sha256(new TextEncoder().encode("qvitrn-token-1/conformance-pq-2")));
  const secretKey = sha256(new TextEncoder().encode("qvitrn-token-1/conformance-ed25519-2"));
  const publicKey = ed25519.getPublicKey(secretKey);
  return {
    keyId: keyIdOf(pq.publicKey, publicKey),
    pq: { publicKey: pq.publicKey, secretKey: pq.secretKey },
    classic: { publicKey, secretKey },
  };
}

export function createOfficer() {
  const pq = ml_dsa65.keygen();
  const secretKey = ed25519.utils.randomSecretKey();
  const publicKey = ed25519.getPublicKey(secretKey);
  return {
    keyId: keyIdOf(pq.publicKey, publicKey),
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

export function signProfile(intent, officer, profile) {
  const { domain, context } = profileBytes(profile);
  const message = messageFor(intent, domain);
  return {
    mlDsa: ml_dsa65.sign(message, officer.pq.secretKey, { context }),
    ed25519: ed25519.sign(message, officer.classic.secretKey),
  };
}

export function verifyProfile(intent, signatures, publicKeys, profile) {
  if (!(publicKeys?.mlDsa instanceof Uint8Array) || publicKeys.mlDsa.length !== 1952) return false;
  if (!(publicKeys?.ed25519 instanceof Uint8Array) || publicKeys.ed25519.length !== 32) return false;
  if (!(signatures?.mlDsa instanceof Uint8Array) || signatures.mlDsa.length !== 3309) return false;
  if (!(signatures?.ed25519 instanceof Uint8Array) || signatures.ed25519.length !== 64) return false;
  try {
    const { domain, context } = profileBytes(profile);
    const message = messageFor(intent, domain);
    if (!ml_dsa65.verify(signatures.mlDsa, message, publicKeys.mlDsa, { context })) return false;
    return ed25519.verify(signatures.ed25519, message, publicKeys.ed25519);
  } catch {
    return false;
  }
}

export function publicKeysOf(officer) {
  return { mlDsa: officer.pq.publicKey, ed25519: officer.classic.publicKey };
}
