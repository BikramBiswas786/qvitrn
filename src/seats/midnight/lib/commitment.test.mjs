import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { COMMITMENT_SENTENCE, COMMITMENT_SHA256 } from "./commitment.mjs";

test("the commitment cell is the sentence, not a seal file", () => {
  const digest = createHash("sha256").update(COMMITMENT_SENTENCE).digest("hex");
  assert.equal(digest, COMMITMENT_SHA256);
  assert.equal(COMMITMENT_SENTENCE.includes("\n"), true);
  assert.equal(COMMITMENT_SENTENCE.includes("{"), false);
});
