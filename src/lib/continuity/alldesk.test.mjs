// @ts-nocheck
import assert from "node:assert/strict";
import test from "node:test";
import { rehearseAll } from "./alldesk.mjs";

test("the local desk runs drip frames, capsule, mail, calendar, alias, and login", async () => {
  const report = await rehearseAll();
  assert.equal(report.ok, true, JSON.stringify(report.steps.filter((step) => !step.ok)));
  assert.match(report.status, /without the witness/);
  assert.ok(report.ms < 20000);
});
