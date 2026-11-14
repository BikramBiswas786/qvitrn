import assert from "node:assert/strict";
import test from "node:test";
import { rehearseIdentity } from "./identity.mjs";

test("a presentation hides a claim and refuses another verifier", async () => {
  const report = await rehearseIdentity();
  assert.equal(report.ok, true, JSON.stringify(report.steps?.filter((step) => !step.ok) ?? report));
  assert.ok(report.ms < 20000);
  assert.match(report.status, /Hidden claim stayed hidden/);
  assert.match(report.status, /Wrong verifier/);
  assert.match(report.status, /Verifier files merged/);
  assert.match(report.status, /No password, no hosted sign-in/);
});
