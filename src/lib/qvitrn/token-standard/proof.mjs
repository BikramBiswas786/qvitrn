/**
 * Track B. Production target. Compact does not verify this proof.
 * The off-chain ML-DSA-65 check can succeed. The state transition still refuses.
 */
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { canonicalBody, messageOf, verifyProfile, verifyToken } from "./keys.mjs";

export const PROOF = {
  profile: "qvitrn-token-proof-1",
  status: "not-implemented",
  enforcement: "none",
  statement:
    "I know a valid signature under a public key such that Verify(algorithm, parameter set, public key, message, signature) is true, and the message is the canonical Q-VITRN intent bound to the profile, chain, contract, asset, operation, nonce, expiry, previous state hash, policy hash, and state transition.",
  publicInputs: [
    "profile",
    "algorithm",
    "parameterSet",
    "publicKey",
    "signature",
    "messageHash",
    "chainId",
    "contract",
    "assetId",
    "tokenId",
    "nonce",
    "expiry",
    "previousStateHash",
    "stateTransition",
    "officerSet",
    "revRequirement",
    "domain",
  ],
  proofSystem: null,
  transparent: null,
  quantumStatus: "not-analyzed",
  proofSize: null,
  provingTime: null,
  proverMemory: null,
  compactCost: null,
  measured: false,
};

const DOMAIN = new TextEncoder().encode("qvitrn-token-proof-1\0");

/** A server saying it ran a verifier is not a proof. */
export function acceptProof() {
  return { ok: false, reason: "not-implemented", enforcement: "none" };
}

export function proofBinds(inputs) {
  const missing = PROOF.publicInputs.filter((key) => inputs[key] === undefined || inputs[key] === "");
  return missing.length === 0 ? "" : "binding";
}

export function messageHashOf(intent) {
  const body = intent.standard === "qvitrn-token-1" ? messageOf(intent) : new TextEncoder().encode(canonicalBody(intent));
  return bytesToHex(sha256(body));
}

export function proofInputHash(inputs) {
  const body = new TextEncoder().encode(canonicalBody(inputs));
  const bytes = new Uint8Array(DOMAIN.length + body.length);
  bytes.set(DOMAIN, 0);
  bytes.set(body, DOMAIN.length);
  return bytesToHex(sha256(bytes));
}

function same(left, right) {
  return String(left) === String(right);
}

/**
 * Checks the signature off-chain, then refuses the transition.
 * A matching public-input hash is not a Compact proof.
 */
export function evaluateProof({ intent, signatures, publicKeys, inputs }) {
  if (proofBinds(inputs)) {
    return { ok: false, reason: "binding", enforcement: "none", offChain: "not-checked", pq_proof: "not-produced" };
  }
  if (!same(inputs.profile, intent?.standard) || !same(inputs.nonce, intent?.nonce) || inputs.messageHash !== messageHashOf(intent)) {
    return { ok: false, reason: "binding", enforcement: "none", offChain: "not-checked", pq_proof: "not-produced" };
  }
  const verified = intent.standard === "qvitrn-token-1"
    ? verifyToken(intent, signatures, publicKeys)
    : verifyProfile(intent, signatures, publicKeys, intent.standard);
  if (!verified) {
    return { ok: false, reason: "ml-dsa", enforcement: "application", offChain: "refused", pq_proof: "not-produced" };
  }
  return {
    ok: false,
    reason: "not-implemented",
    enforcement: "application",
    offChain: "ml-dsa-65-verified",
    pq_proof: "not-produced",
    inputHash: proofInputHash(inputs),
    mainnet_eligible: false,
  };
}
