/** Second message builder. Same ML-DSA primitive, independently assembled bytes. */
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { canonicalJsonAlt } from "./canonical-alt.mjs";

const CONTEXT = new TextEncoder().encode("qht-pq-1");
const DOMAIN = new TextEncoder().encode("QHT-PQ-1\0");

export function messageAlt(intent) {
  const body = new TextEncoder().encode(canonicalJsonAlt(intent));
  const message = new Uint8Array(DOMAIN.length + body.length);
  message.set(DOMAIN, 0);
  message.set(body, DOMAIN.length);
  return message;
}

export function verifyAlt(intent, signature, publicKey) {
  return ml_dsa65.verify(signature, messageAlt(intent), publicKey, { context: CONTEXT });
}
