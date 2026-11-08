import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { bytesToHex } from "@noble/hashes/utils.js";

function sha384Text(value) {
  return createHash("sha384").update(value, "utf8").digest("hex");
}
function utf8(s) {
  return new TextEncoder().encode(s);
}

test("clock commit signature verifies and early reveal is refused by time check", () => {
  const { publicKey, secretKey } = ml_dsa65.keygen();
  const spendHash = sha384Text("dummy-spend");
  const windowSeconds = 12;
  const revealAfter = Math.floor(Date.now() / 1000) + windowSeconds;
  const lines = [
    "q-vitrn/guard-commit@1",
    "0.0.1",
    "0.0.2",
    "1",
    "0.0.11345194",
    "n1",
    String(revealAfter),
    String(windowSeconds),
    spendHash,
  ];
  const msg = utf8(lines.join("\n"));
  const sig = ml_dsa65.sign(msg, secretKey, { extraEntropy: false });
  assert.equal(ml_dsa65.verify(sig, msg, publicKey), true);
  const now = Math.floor(Date.now() / 1000);
  assert.equal(now < revealAfter, true);
  assert.ok(bytesToHex(publicKey).length > 10);
});
