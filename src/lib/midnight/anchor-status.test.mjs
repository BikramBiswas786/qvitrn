import assert from "node:assert/strict";
import test from "node:test";
import { classifyAnchorResult } from "./anchor-status.mjs";

test("a receipt is confirmed; a hang or a late refusal is unknown; a desk refusal before submit is not a chain write", () => {
  assert.equal(classifyAnchorResult({ ok: true, tx: "ab", status: 200 }), "confirmed");
  assert.equal(classifyAnchorResult({ ok: true, replay: true, tx: "ab", status: 200 }), "confirmed");
  assert.equal(classifyAnchorResult({ ok: false, status: 0, pending: true }), "outcome-unknown");
  assert.equal(classifyAnchorResult({ ok: false, status: 503, pending: true, notSubmitted: true, detail: "Fee cursor 1 of 9. No transfer yet. Nothing was submitted." }), "failed-before-submit");
  assert.equal(classifyAnchorResult({ ok: false, status: 409, unresolved: true }), "outcome-unknown");
  assert.equal(classifyAnchorResult({ ok: false, status: 401 }), "failed-before-submit");
  assert.equal(classifyAnchorResult({ ok: false, status: 429 }), "failed-before-submit");
  assert.equal(classifyAnchorResult({ ok: false, status: 502 }), "outcome-unknown");
});

// Mocked. These do not call Midnight. They check the labels the button uses.
test("mocked: timeout before submit is failed-before-submit; timeout after submit is unknown", () => {
  const before = classifyAnchorResult({ ok: false, status: 0, detail: "Stopped before the seal was sent. Nothing was submitted." });
  const after = classifyAnchorResult({ ok: false, status: 0, pending: true, unresolved: true, detail: "The desk did not return a receipt in time." });
  assert.equal(before, "failed-before-submit");
  assert.equal(after, "outcome-unknown");
});

test("mocked: a duplicate click with a stored receipt is confirmed and is not a second write", () => {
  const first = classifyAnchorResult({ ok: true, tx: "cd".repeat(32), status: 200 });
  const again = classifyAnchorResult({ ok: true, replay: true, tx: "cd".repeat(32), status: 200 });
  assert.equal(first, "confirmed");
  assert.equal(again, "confirmed");
});

test("mocked: indexer lag and desk/indexer disagreement stay unknown until this transaction has evidence", () => {
  const lag = classifyAnchorResult({ ok: false, status: 503, pending: true, detail: "Indexer has no receipt yet." });
  const disagree = classifyAnchorResult({ ok: false, status: 502, detail: "Desk says submitted; indexer has no match." });
  assert.equal(lag, "outcome-unknown");
  assert.equal(disagree, "outcome-unknown");
});
