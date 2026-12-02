import assert from "node:assert/strict";
import test from "node:test";
import { conformanceOfficer, publicKeysOf, signToken } from "./keys.mjs";
import { PROOF, evaluateProof, messageHashOf, proofInputHash } from "./proof.mjs";
import { conformanceVector } from "./ledger.mjs";

function inputsFor(intent) {
  const inputs = {};
  for (const key of PROOF.publicInputs) inputs[key] = "bound";
  inputs.profile = intent.standard;
  inputs.algorithm = "ml-dsa-65";
  inputs.parameterSet = "fips-204";
  inputs.nonce = String(intent.nonce);
  inputs.messageHash = messageHashOf(intent);
  inputs.domain = "qvitrn-token-proof-1";
  return inputs;
}

test("a verified ML-DSA signature still does not move under pq-proof", () => {
  const officer = conformanceOfficer();
  const intent = { standard: "qvitrn-token-1", version: 1, intent: "transfer", nonce: 0, amount: "1" };
  const signatures = signToken(intent, officer);
  const inputs = inputsFor(intent);
  const held = evaluateProof({ intent, signatures, publicKeys: publicKeysOf(officer), inputs });
  assert.equal(held.ok, false);
  assert.equal(held.reason, "not-implemented");
  assert.equal(held.offChain, "ml-dsa-65-verified");
  assert.equal(held.pq_proof, "not-produced");
  assert.equal(held.mainnet_eligible, false);
  const flipped = new Uint8Array(signatures.mlDsa);
  flipped[flipped.length - 1] ^= 1;
  const bad = evaluateProof({
    intent,
    signatures: { mlDsa: flipped, ed25519: signatures.ed25519 },
    publicKeys: publicKeysOf(officer),
    inputs,
  });
  assert.equal(bad.reason, "ml-dsa");
  const other = evaluateProof({
    intent,
    signatures,
    publicKeys: publicKeysOf(officer),
    inputs: { ...inputs, nonce: "1" },
  });
  assert.equal(other.reason, "binding");
  assert.notEqual(proofInputHash(inputs), proofInputHash({ ...inputs, nonce: "1" }));
});

test("the fungible vector is unchanged by the proof statement", () => {
  assert.equal(conformanceVector().stateHashAfterBoth, "ebf807a8729ac1553963b60f384261f830830a60b5cf7b30f5e4c3c00b751512");
});
