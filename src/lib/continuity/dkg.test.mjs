import assert from "node:assert/strict";
import test from "node:test";
import { rehearseDkg } from "./dkg.mjs";

test("three contributions open the file and one contribution does not", async () => {
  const report = await rehearseDkg();
  assert.equal(report.ok, true, report.steps.filter(/** @param {any} [step] */ (step) => !step.ok).map(/** @param {any} [step] */ (step) => step.detail).join("; "));
});
