import assert from "node:assert/strict";
import test from "node:test";
import { rehearseFolio } from "./folio.mjs";

test("one folio covers contacts, a sealed slot, a file digest, and a freshness window", async () => {
  const report = await rehearseFolio();
  assert.equal(report.ok, true, JSON.stringify(report.steps.filter(/** @param {any} [step] */ (step) => !step.ok)));
  assert.equal(report.steps.length, 16);
  assert.ok(report.ms < 8000);
  assert.match(report.status, /Subject absent/);
  assert.match(report.status, /Stale window refused/);
  assert.match(report.status, /Elided card verifies/);
});
