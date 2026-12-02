import assert from "node:assert/strict";
import test from "node:test";
import { PRETZEL, encodingOf, verifyPretzel } from "./pretzel.mjs";

test("the official Pretzel-(4,4) vectors fit the published encoding and still do not verify", () => {
  assert.equal(PRETZEL.kat.vectors, 3);
  assert.equal(PRETZEL.kat.vector0.verified, false);
  assert.equal(PRETZEL.linkError.includes("macOS AArch64"), true);
  const pk = new Uint8Array(1742);
  const tag = new TextEncoder().encode(PRETZEL.parameterTag);
  pk.set(tag);
  const sig = new Uint8Array(1361);
  assert.equal(encodingOf(pk, sig), "");
  assert.equal(verifyPretzel(pk, sig).ok, false);
  assert.equal(verifyPretzel(pk, sig).reason, "native-backend-unavailable");
  pk[0] ^= 1;
  assert.equal(encodingOf(pk, sig), "parameter");
  assert.equal(PRETZEL.equalToMlDsa, false);
  assert.equal(PRETZEL.audited, false);
});
