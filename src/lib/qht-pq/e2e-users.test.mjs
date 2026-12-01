import assert from "node:assert/strict";
import test from "node:test";
import { runUserCases } from "./e2e-users.mjs";

test("user business cases pass on the hybrid standard", () => {
  const report = runUserCases();
  assert.equal(report.passed, 17);
  assert.equal(report.checks, 17);
  assert.equal(report.chainVerifiesPqSignatures, false);
  assert.equal(report.cases.every((row) => row.ok), true);
});
