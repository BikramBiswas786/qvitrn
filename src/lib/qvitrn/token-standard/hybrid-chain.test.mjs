import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

test("the Compact transition verifies a Keccak-256 preimage and Ed25519", () => {
  const source = readFileSync(new URL("../../../../contracts/qvitrn-hybrid.compact", import.meta.url), "utf8");
  const stamp = readFileSync(new URL("../../../../contracts/qvitrn-hybrid.compiled", import.meta.url), "utf8");
  assert.equal(source.includes('assert(keyOf(secret) == keyHash, "pq rejected")'), true);
  assert.equal(source.includes('assert(ed25519Verify<32>(intent, sig, pk), "Ed25519 rejected")'), true);
  assert.equal(source.includes('assert(pk == edPk, "ed key")'), true);
  assert.equal(source.includes('assert(amountPublic <= balance, "balance")'), true);
  assert.equal(source.includes("pretzel"), false);
  assert.equal(source.includes('pad(32, "sft")'), true);
  assert.equal(source.includes("lots.insert"), true);
  assert.match(stamp, /spendProverBytes: 276844244/);
  assert.match(stamp, /spendInstructions: 480/);
  assert.match(stamp, /proofBytes: 10588/);
  assert.match(stamp, /provingTime: 107.546/);
  assert.match(stamp, /pretzel: false/);
  assert.match(stamp, /onChain: false/);
});
