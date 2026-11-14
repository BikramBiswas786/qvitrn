import assert from "node:assert/strict";
import test from "node:test";
import { rehearseCeremony } from "./ceremony.mjs";

test("three OS processes deal a file and a tampered contribution fails", async () => {
  const report = await rehearseCeremony();
  assert.equal(report.ok, true, JSON.stringify(report.steps?.filter(/** @param {any} [step] */ (step) => !step.ok) ?? report));
  assert.equal(report.witnessed, false);
  assert.equal(report.processes, 3);
  assert.match(report.status, /Three processes opened the file/);
  assert.match(report.status, /Not a witnessed room/);
  assert.match(report.status, /Not an audit/);
});
