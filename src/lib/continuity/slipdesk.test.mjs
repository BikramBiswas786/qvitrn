import assert from "node:assert/strict";
import test from "node:test";
import { rehearseSlipDesk } from "./slipdesk.mjs";

test("slip desk covers paper, helper key, ticket, and a shown second claimant", async () => {
  const report = await rehearseSlipDesk();
  assert.equal(report.ok, true, JSON.stringify(report.steps.filter(/** @param {any} [step] */ (step) => !step.ok)));
  assert.equal(report.steps.length, 17);
  assert.ok(report.ms < 8000);
  assert.ok(report.stripChars < 96);
  assert.match(report.status, /Note opened/);
  assert.match(report.status, /Wrong key refused/);
  assert.match(report.status, /second claimant/);
});
