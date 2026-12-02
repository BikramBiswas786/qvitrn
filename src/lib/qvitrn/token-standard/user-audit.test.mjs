import assert from "node:assert/strict";
import test from "node:test";
import { userAudit } from "./user-audit.mjs";

test("a user who does not trust the library can reproduce the hybrid checks", () => {
  const report = userAudit();
  assert.equal(report.sourceOk, true);
  assert.equal(report.effectsOk, true);
  assert.equal(report.cryptoOk, true);
  assert.equal(report.pretzelVerified, false);
  assert.equal(report.mlDsaVerifiedInCircuit, false);
  assert.equal(report.proofExecuted, false);
  assert.equal(report.rawKeccakMatchesCircuit, true);
  assert.equal(report.proverBytes > 0, true);
  assert.match(report.allowedClaim, /Keccak-256 preimage and an Ed25519 signature/);
  assert.match(report.refusedClaim, /Pretzel or ML-DSA-65/);
});
