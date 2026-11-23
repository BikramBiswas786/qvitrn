import assert from "node:assert/strict";
import test from "node:test";
import { classifyAnchorResult } from "./anchor-status.mjs";

test("a receipt is confirmed; a hang or a late refusal is unknown; a desk refusal before submit is not a chain write", () => {
  assert.equal(classifyAnchorResult({ ok: true, tx: "ab", status: 200 }), "confirmed");
  assert.equal(classifyAnchorResult({ ok: true, replay: true, tx: "ab", status: 200 }), "confirmed");
  assert.equal(classifyAnchorResult({ ok: false, status: 0, pending: true }), "outcome-unknown");
  assert.equal(classifyAnchorResult({ ok: false, status: 503, pending: true }), "outcome-unknown");
  assert.equal(classifyAnchorResult({ ok: false, status: 409, unresolved: true }), "outcome-unknown");
  assert.equal(classifyAnchorResult({ ok: false, status: 401 }), "failed-before-submit");
  assert.equal(classifyAnchorResult({ ok: false, status: 429 }), "failed-before-submit");
  assert.equal(classifyAnchorResult({ ok: false, status: 502 }), "outcome-unknown");
});
