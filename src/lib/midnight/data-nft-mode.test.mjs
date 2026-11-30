import assert from "node:assert/strict";
import test from "node:test";
import { randomBytes } from "@noble/hashes/utils.js";
import { commitment32, modeById, planHold, rotationRecord } from "./data-nft-mode.mjs";

test("seal mode is a commitment and does not ask for a server cell", () => {
  const hash = "ab".repeat(48);
  const plan = planHold({ mode: 0, plaintextSha384: hash, objectId: "11".repeat(16) });
  assert.equal(plan.key, "seal");
  assert.equal(plan.commitment, commitment32(hash));
  assert.equal(plan.serverCell, false);
  assert.equal(plan.chunkCount, 0);
});

test("hybrid plans chunks locally", () => {
  const objectId = randomBytes(16).reduce((hex, byte) => hex + byte.toString(16).padStart(2, "0"), "");
  const plan = planHold({
    mode: 1,
    plaintextSha384: "cd".repeat(48),
    objectId,
    ciphertext: new Uint8Array(70_000),
  });
  assert.equal(plan.key, "hybrid");
  assert.ok(plan.chunkCount > 1);
  assert.equal(plan.chunkRoot.length, 64);
  assert.equal(plan.serverCell, false);
});

test("public and shielded stay off the server cell path", () => {
  assert.equal(modeById(2).key, "public");
  assert.equal(modeById(3).key, "shielded");
  const plan = planHold({ mode: 2, plaintextSha384: "ef".repeat(48), objectId: "22".repeat(16) });
  assert.equal(plan.phraseLeavesBrowser, false);
});

test("rotation record refuses a bad object id", () => {
  assert.throws(() => rotationRecord("nope", 2, "aa", "bb"));
  const row = rotationRecord("33".repeat(16), 2, "aa".repeat(32), "bb".repeat(32));
  assert.equal(row.phraseOnServer, false);
  assert.equal(row.generation, 2);
});
