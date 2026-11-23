import assert from "node:assert/strict";
import test from "node:test";
import { assembleChunks, CIPHERTEXT_LIMIT, planChunks } from "./data-nft-chunk.mjs";

const id = "ab".repeat(16);

function sample(n) {
  const bytes = new Uint8Array(n);
  bytes[0] = 1;
  bytes[n - 1] = 2;
  return bytes;
}

test("a small ciphertext plans and rebuilds; the limit is ciphertext size", () => {
  const ct = sample(1000);
  const plan = planChunks(ct, id);
  assert.equal(plan.total, 1000);
  const built = assembleChunks(plan.chunks, plan);
  assert.equal(built.ok, true);
  assert.deepEqual(built.bytes, ct);
  assert.throws(() => planChunks(sample(CIPHERTEXT_LIMIT + 1), id), /ciphertext/);
});

test("missing, duplicate, wrong index, wrong object, and a changed chunk produce no bytes", () => {
  const plan = planChunks(sample(70_000), id);
  const missing = assembleChunks(plan.chunks.slice(1), plan);
  assert.equal(missing.ok, false);
  assert.equal(missing.bytes, undefined);

  const dup = assembleChunks([plan.chunks[0], plan.chunks[0], plan.chunks[2]], plan);
  assert.equal(dup.ok, false);

  const badIndex = { ...plan.chunks[1], index: 99 };
  assert.equal(assembleChunks([plan.chunks[0], badIndex, plan.chunks[2]], plan).ok, false);

  const other = { ...plan.chunks[0], objectId: "cd".repeat(16) };
  assert.equal(assembleChunks([other, ...plan.chunks.slice(1)], plan).ok, false);

  const flipped = new Uint8Array(plan.chunks[0].bytes);
  flipped[0] ^= 1;
  const tampered = { ...plan.chunks[0], bytes: flipped };
  assert.equal(assembleChunks([tampered, ...plan.chunks.slice(1)], plan).ok, false);
});

test("unknown format and a reordered list that still has every index still rebuilds only if commitments hold", () => {
  const plan = planChunks(sample(40_000), id);
  const unknown = { ...plan.chunks[0], schema: "other@1" };
  assert.equal(assembleChunks([unknown, plan.chunks[1]], plan).ok, false);
  const reversed = [...plan.chunks].reverse();
  const built = assembleChunks(reversed, plan);
  assert.equal(built.ok, true);
});
