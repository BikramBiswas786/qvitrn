import assert from "node:assert/strict";
import test from "node:test";
import { rehearseServiceDesk } from "./servicedesk.mjs";

test("service desk holds, reshares, frames, and drops without a mailbox", async () => {
  const report = await rehearseServiceDesk();
  assert.equal(report.ok, true, JSON.stringify(report.steps.filter(/** @param {any} [step] */ (step) => !step.ok)));
  assert.equal(report.steps.length, 13);
  assert.ok(report.ms < 8000);
  assert.match(report.status, /Hold check passed/);
  assert.match(report.status, /Alias retired/);
  assert.match(report.status, /Agent cannot open/);
});
