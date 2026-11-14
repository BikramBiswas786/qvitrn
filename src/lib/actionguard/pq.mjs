/**
 * Category-5 dual signature for one action digest.
 * One process. Not two devices. Not a threshold post-quantum signature.
 * FROST stays classical and is checked separately.
 */
import { ml_dsa87 } from "@noble/post-quantum/ml-dsa.js";
import { slh_dsa_sha2_256f } from "@noble/post-quantum/slh-dsa.js";

const te = new TextEncoder();

/** @param {Uint8Array | number[]} bytes */
function b64(bytes) {
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text);
}

/** @param {string} text */
function unb64(text) {
  const raw = atob(text);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

/** @param {any} [message] */
function messageBytes(message) {
  return te.encode(`actionguard-pq@1|${message}`);
}

export function dealPq() {
  return { dsa: ml_dsa87.keygen(), slh: slh_dsa_sha2_256f.keygen() };
}

/** @param {any} [keys] @param {any} [message] */
export function signPq(keys, message) {
  const bytes = messageBytes(message);
  return {
    type: "actionguard-pq@1",
    deal: "ONE_PROCESS_NOT_TWO_DEVICES",
    postQuantum: true,
    message,
    mlDsa87: { algorithm: "ML-DSA-87", publicKey: b64(keys.dsa.publicKey), value: b64(ml_dsa87.sign(bytes, keys.dsa.secretKey)) },
    slhDsa: { algorithm: "SLH-DSA-SHA2-256f", publicKey: b64(keys.slh.publicKey), value: b64(slh_dsa_sha2_256f.sign(bytes, keys.slh.secretKey)) },
    note: "ML-DSA-87 and SLH-DSA-SHA2-256f, both category 5, one process. Not two devices. Not a substitute for the classical FROST quorum.",
  };
}

/** @param {any} [proof] @param {any} [message] */
export function verifyPq(proof, message) {
  if (!proof || proof.type !== "actionguard-pq@1" || proof.postQuantum !== true || proof.deal !== "ONE_PROCESS_NOT_TWO_DEVICES") return false;
  if (proof.message !== message) return false;
  if (proof.mlDsa87?.algorithm !== "ML-DSA-87" || proof.slhDsa?.algorithm !== "SLH-DSA-SHA2-256f") return false;
  try {
    const bytes = messageBytes(message);
    const dsaOk = ml_dsa87.verify(unb64(proof.mlDsa87.value), bytes, unb64(proof.mlDsa87.publicKey));
    if (!dsaOk) return false;
    return slh_dsa_sha2_256f.verify(unb64(proof.slhDsa.value), bytes, unb64(proof.slhDsa.publicKey)) === true;
  } catch {
    return false;
  }
}
