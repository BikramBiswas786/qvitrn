import assert from "node:assert/strict";
import test from "node:test";
import { agentMay, openAgent, revokeAgent } from "./agents.mjs";
import { activateKey, canAuthorize, openLifecycle, registerKey, revokeKey, rotateKey, suspendKey } from "./lifecycle.mjs";
import { PRETZEL, hybridPretzel, verifyPretzel } from "./pretzel.mjs";
import { PROOF, acceptProof, proofBinds } from "./proof.mjs";
import { refuseDowngrade } from "./assets.mjs";

test("a key moves created, registered, active, and a revoked key cannot spend", () => {
  let key = openLifecycle("qvitrn:key:aa");
  key = registerKey(key);
  key = activateKey(key);
  assert.equal(canAuthorize(key), true);
  const next = rotateKey(key, "qvitrn:key:bb");
  assert.equal(next.status, "rotated");
  assert.equal(canAuthorize(next), false);
  const live = activateKey(registerKey(openLifecycle("qvitrn:key:cc")));
  assert.equal(suspendKey(live).status, "suspended");
  assert.equal(canAuthorize(revokeKey(live)), false);
});

test("an agent cannot spend outside its scope or rewrite its policy", () => {
  const policy = openAgent({
    agentKeyId: "qvitrn:key:agent",
    ownerKeyId: "qvitrn:key:owner",
    emergencyKeyId: "qvitrn:key:emergency",
    assets: ["QV-LAB"],
    operations: ["transfer"],
    amountLimit: "10",
    expiresAt: 1_700_003_600,
    recipients: ["qvitrn:key:desk"],
    rateLimit: 1,
    humanApproval: "5",
    receiptDestination: "qvitrn:evidence:lab",
  });
  assert.equal(agentMay(policy, { asset_id: "QV-LAB", intent: "transfer", to_key_id: "qvitrn:key:desk", amount: "4" }, 1_700_000_000), "");
  assert.equal(agentMay(policy, { asset_id: "QV-OTHER", intent: "transfer", amount: "1" }, 1_700_000_000), "asset");
  assert.equal(agentMay(policy, { asset_id: "QV-LAB", intent: "burn", amount: "1" }, 1_700_000_000), "operation");
  assert.equal(agentMay(policy, { asset_id: "QV-LAB", intent: "transfer", amount: "9" }, 1_700_000_000), "approval");
  assert.equal(revokeAgent(policy, "qvitrn:key:agent").reason, "owner");
  assert.equal(revokeAgent(policy, "qvitrn:key:emergency").ok, true);
});

test("Pretzel and the proof wrapper are recorded and not implemented", () => {
  assert.equal(PRETZEL.parameterSets["Pretzel-(4,4)"].signatureBytes, 1361);
  assert.equal(PRETZEL.parameterSets["Pretzel-(4,4)"].publicKeyBytes, 1742);
  assert.equal(PRETZEL.audited, false);
  assert.equal(PRETZEL.equalToMlDsa, false);
  assert.equal(PRETZEL.compact.measured, false);
  assert.equal(verifyPretzel().reason, "not-implemented");
  assert.equal(hybridPretzel()["valid Pretzel + valid Ed25519"], "not-tested");
  assert.equal(PROOF.status, "not-implemented");
  assert.equal(PROOF.compactCost, null);
  assert.equal(acceptProof().ok, false);
  assert.equal(proofBinds({ profile: "qvitrn-token-proof-1" }), "binding");
});

test("a pq-proof intent cannot be downgraded to application", () => {
  assert.equal(refuseDowngrade("pq-proof", "application"), "downgrade");
  assert.equal(refuseDowngrade("native-circuit", "rev-proof"), "downgrade");
  assert.equal(refuseDowngrade("application", "application"), "");
});
