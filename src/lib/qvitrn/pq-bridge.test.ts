import assert from "node:assert/strict";
import test from "node:test";
import { buildIntent, canonicalIntent, intentDigest, sealIntent, verifyIntent, witnessFor } from "./pq-bridge.ts";

test("a changed byte fails ML-DSA verification and would write nothing", () => {
  const built = buildIntent({ source: "hedera", dest: "starknet", amount: 3, nonce: "nonce1234", expiry: Date.now() + 60_000 });
  assert.equal(built.ok, true);
  if (!built.ok) return;
  assert.equal(built.intent.witness, "midnight");
  assert.equal(witnessFor("midnight", "hedera"), "starknet");
  const sealed = sealIntent(built.intent);
  assert.equal(verifyIntent(built.intent, sealed.signature, sealed.publicKey), true);
  const flipped = { ...built.intent, amount: 4 };
  assert.notEqual(intentDigest(flipped), sealed.digest);
  assert.equal(verifyIntent(flipped, sealed.signature, sealed.publicKey), false);
  assert.equal(canonicalIntent(built.intent).includes("preview-tNIGHT-raw"), true);
});

test("amount and rail checks fail closed", () => {
  assert.equal(buildIntent({ source: "midnight", dest: "midnight", amount: 1, nonce: "nonce1234", expiry: Date.now() + 1000 }).ok, false);
  assert.equal(buildIntent({ source: "midnight", dest: "hedera", amount: 0, nonce: "nonce1234", expiry: Date.now() + 1000 }).ok, false);
  assert.equal(buildIntent({ source: "midnight", dest: "hedera", amount: 101, nonce: "nonce1234", expiry: Date.now() + 1000 }).ok, false);
});
