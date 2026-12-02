/**
 * Track B. The primary near-term target is a Compact-verified proof that a PQ
 * signature verified. This file specifies the statement. It does not produce a proof.
 */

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

/** A server saying it ran a verifier is not a proof. */
export function acceptProof() {
  return { ok: false, reason: "not-implemented", enforcement: "none" };
}

export function proofBinds(inputs) {
  const missing = PROOF.publicInputs.filter((key) => inputs[key] === undefined || inputs[key] === "");
  return missing.length === 0 ? "" : "binding";
}
