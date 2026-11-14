import assert from "node:assert/strict";
import test from "node:test";
import { rehearseCapsule } from "./capsule.mjs";

test("two-level capsule opens from two groups and refuses one group or a flipped word", async () => {
  const report = await rehearseCapsule();
  assert.equal(report.ok, true, JSON.stringify(report.steps?.filter((step) => !step.ok) ?? report));
  assert.match(report.status, /Two levels opened/);
  assert.match(report.status, /One group refused/);
  assert.match(report.status, /A flipped word refused/);
  assert.match(report.sample, /^qvcap1 g1 m1 /);
  assert.ok(report.ms < 15000);
});
