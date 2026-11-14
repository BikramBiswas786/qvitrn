import assert from "node:assert/strict";
import test from "node:test";
import { snapshot } from "./snapshot.mjs";

test("readiness snapshot records passes and leaves external gates unknown", async () => {
  const report = await snapshot();
  assert.equal(report.paidPilot, false);
  assert.equal(report.liveProvider, false);
  assert.equal(report.provenIndependentDevices, false);
  assert.match(report.label, /NOT MONEY/);
  assert.match(report.label, /NO CUSTOMER/);
  for (const item of report.steps) assert.equal(item.ok, true, `${item.id} ${item.actual}`);
  assert.equal(report.failed, 0);
  assert.equal(report.gates.find((gate) => gate.id === "action-guard")?.result, "PASS");
  assert.equal(report.gates.find((gate) => gate.id === "separated-keygen")?.result, "PASS");
  assert.equal(report.gates.find((gate) => gate.id === "real-world-validation")?.result, "UNKNOWN");
  assert.equal(report.gates.find((gate) => gate.id === "file-exchange-handoff")?.result, "PASS");
  assert.equal(report.gates.find((gate) => gate.id === "multi-device-ceremony")?.result, "UNKNOWN");
  assert.equal(report.gates.find((gate) => gate.id === "audit")?.result, "UNKNOWN");
  assert.equal(report.audit, "NOT AUDITED");
  assert.equal(JSON.stringify(report.bundle).includes("secretKey"), false);
});
