import assert from "node:assert/strict";
import test from "node:test";
import { rehearsePost } from "./post.mjs";

test("local post sends a letter, syncs a mailbox, and merges a calendar", async () => {
  const report = await rehearsePost();
  assert.equal(report.ok, true, JSON.stringify(report.steps?.filter((step) => !step.ok) ?? report));
  assert.ok(report.ms < 20000);
  assert.match(report.status, /Mail handshake delivered the letter/);
  assert.match(report.status, /Alias retired/);
  assert.match(report.status, /Mailbox synced/);
  assert.match(report.status, /Calendar merged/);
  assert.match(report.status, /No public mail server/);
});
