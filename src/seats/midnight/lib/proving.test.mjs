import assert from "node:assert/strict";
import test from "node:test";
import { provingDecision } from "./proving.mjs";

test("wallet prover wins over a URL", () => {
  const decision = provingDecision({ hasWalletProver: true, proofServerUrl: "https://proof.example" });
  assert.equal(decision.mode, "wallet");
  assert.equal(decision.ok, true);
});

test("Lace path is localhost only", () => {
  const decision = provingDecision({ hasWalletProver: false, proofServerUrl: "http://127.0.0.1:6300" });
  assert.equal(decision.mode, "local");
  assert.equal(decision.ok, true);
});

test("a remote proof server is refused", () => {
  const decision = provingDecision({ hasWalletProver: false, proofServerUrl: "https://proof.example" });
  assert.equal(decision.mode, "refused");
  assert.equal(decision.ok, false);
});
