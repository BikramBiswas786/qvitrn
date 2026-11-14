// @ts-nocheck
import assert from "node:assert/strict";
import test from "node:test";
import { stressFountain } from "./fountain.mjs";

test("drip frames recover after random loss and refuse a damaged frame", () => {
  const report = stressFountain(24);
  assert.equal(report.ok, true, report.detail);
  assert.equal(report.recovered, 24);
  assert.ok(report.ms < 8000);
});
