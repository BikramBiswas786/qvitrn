// @ts-nocheck
import assert from "node:assert/strict";
import test from "node:test";
import { approveReview, normalizeDesk, openLead, toCsv, toMarkdown } from "./lead.mjs";

function memory() {
  const map = new Map();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => map.set(key, value),
  };
}

test("two desks do not share rows, and a denied path cannot be approved", () => {
  const storage = memory();
  const north = openLead(storage, "Northwind Lead");
  const kepler = openLead(storage, "kepler");
  assert.equal(north.deskId, "northwindlead");
  assert.equal(kepler.deskId, "kepler");
  assert.equal(north.archive.length, 0);
  const denied = approveReview(north, "pr-rules", "ada");
  assert.equal(denied.ok, false);
  const ok = approveReview(north, "pr-invoice", "ada");
  assert.equal(ok.ok, true);
  assert.equal(ok.record.sealOk, true);
  assert.equal(JSON.stringify(ok.record).includes("BEGIN"), false);
  const again = openLead(storage, "kepler");
  assert.equal(again.archive.length, 0);
  assert.equal(toMarkdown(north).includes("#43"), true);
  assert.equal(toCsv(north).includes("secret-path"), true);
  assert.equal(normalizeDesk("  "), "this-browser");
});
