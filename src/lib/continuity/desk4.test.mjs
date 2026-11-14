import assert from "node:assert/strict";
import test from "node:test";
import { rehearseDesk4 } from "./desk4.mjs";

test("one local desk seals mail, calendar, alias, and login", async () => {
  const report = await rehearseDesk4();
  assert.equal(report.ok, true, JSON.stringify(report.steps?.filter((step) => !step.ok) ?? report));
  assert.ok(report.ms < 15000);
  assert.match(report.status, /Mail opened/);
  assert.match(report.status, /Subject absent/);
  assert.match(report.status, /Replay refused/);
  assert.match(report.status, /Calendar conflict refused/);
  assert.match(report.status, /Alias retired/);
  assert.match(report.status, /Login replay refused/);
  assert.match(report.status, /Letter sealed/);
  assert.match(report.status, /Calendar exported/);
  assert.match(report.status, /Login head moved/);
  assert.match(report.status, /Login heads merged/);
});
