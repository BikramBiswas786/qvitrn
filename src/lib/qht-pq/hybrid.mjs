import { hkdf } from "@noble/hashes/hkdf.js";
import { sha384 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { ml_kem768 } from "@noble/post-quantum/ml-kem.js";
import { x25519 } from "@noble/curves/ed25519.js";

/**
 * QHT-PQ-1 hybrid key establishment (profile 1B).
 *
 * This is the protocol's own combiner. It is not RFC 10024 TLS and must not
 * be treated as carrying the TLS security argument.
 *
 * master = HKDF-SHA-384(
 *   salt = "QHT-PQ-1-hybrid-v1",
 *   ikm  = ss_pq || ss_classic,
 *   info = "qht-pq-1" || 0x00 || protocol || version || chain_id || contract || key_ids
 * )
 *
 * Both shared secrets must be produced from independent randomness.
 * Omitting either component is a different profile and must not use this function.
 */

const SALT = new TextEncoder().encode("QHT-PQ-1-hybrid-v1");
const INFO_PREFIX = new TextEncoder().encode("qht-pq-1\0");

export function hybridMasterKey({
  pqSharedSecret,
  classicSharedSecret,
  chainId,
  contract,
  keyIds,
}) {
  if (!(pqSharedSecret instanceof Uint8Array) || pqSharedSecret.length !== 32) {
    throw new Error("pq shared secret must be 32 bytes");
  }
  if (!(classicSharedSecret instanceof Uint8Array) || classicSharedSecret.length !== 32) {
    throw new Error("classic shared secret must be 32 bytes");
  }
  if (typeof chainId !== "string" || typeof contract !== "string" || typeof keyIds !== "string") {
    throw new Error("context strings required");
  }
  const context = new TextEncoder().encode(`${chainId}|${contract}|${keyIds}`);
  const info = new Uint8Array(INFO_PREFIX.length + context.length);
  info.set(INFO_PREFIX, 0);
  info.set(context, INFO_PREFIX.length);
  const ikm = new Uint8Array(pqSharedSecret.length + classicSharedSecret.length);
  ikm.set(pqSharedSecret, 0);
  ikm.set(classicSharedSecret, pqSharedSecret.length);
  return hkdf(sha384, ikm, SALT, info, 32);
}

/** Produce a fresh ML-KEM-768 encapsulation and an X25519 ephemeral share against a recipient. */
export function hybridEncapsulate(recipientKemPublic, recipientX25519Public) {
  const pq = ml_kem768.encapsulate(recipientKemPublic);
  const ephemeral = x25519.utils.randomSecretKey();
  const classic = x25519.getSharedSecret(ephemeral, recipientX25519Public);
  return {
    kemCipherText: pq.cipherText,
    pqSharedSecret: pq.sharedSecret,
    x25519EphemeralPublic: x25519.getPublicKey(ephemeral),
    classicSharedSecret: classic,
  };
}

export function hybridDecapsulate(kemCipherText, kemSecret, x25519EphemeralPublic, x25519Secret) {
  const pqSharedSecret = ml_kem768.decapsulate(kemCipherText, kemSecret);
  const classicSharedSecret = x25519.getSharedSecret(x25519Secret, x25519EphemeralPublic);
  return { pqSharedSecret, classicSharedSecret };
}

export function hybridMasterHex(args) {
  return bytesToHex(hybridMasterKey(args));
}
