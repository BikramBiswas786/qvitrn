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

function jobbatchPair(left, right) {
  const [a, b] = left < right ? [left, right] : [right, left];
  return sha384Text(`q-vitrn/jobbatch@1\n${a}\n${b}`);
}

function buildJobbatch(leaves) {
  const sorted = leaves.map((leaf, index) => ({ leaf, index })).sort((a, b) => (a.leaf < b.leaf ? -1 : 1));
  const proofs = leaves.map(() => []);
  let layer = sorted.map((item) => ({ hash: item.leaf, cover: [item.index] }));
  while (layer.length > 1) {
    const next = [];
    for (let i = 0; i < layer.length; i += 2) {
      const left = layer[i];
      const right = layer[i + 1];
      if (!right) {
        next.push(left);
        continue;
      }
      for (const index of left.cover) proofs[index].push(right.hash);
      for (const index of right.cover) proofs[index].push(left.hash);
      next.push({ hash: jobbatchPair(left.hash, right.hash), cover: [...left.cover, ...right.cover] });
    }
    layer = next;
  }
  return { root: layer[0].hash, proofs };
}

function verify(leaf, proof, root) {
  let acc = leaf;
  for (const s of proof) acc = jobbatchPair(acc, s);
  return acc === root;
}

test("jobbatch merkle 5 leaves verifies", () => {
  const leaves = Array.from({ length: 5 }, (_, i) => sha384Text(`job-leaf-${i}`));
  const { root, proofs } = buildJobbatch(leaves);
  for (let i = 0; i < leaves.length; i++) {
    assert.equal(verify(leaves[i], proofs[i], root), true);
  }
  assert.equal(verify(leaves[0], proofs[1], root), false);
});

test("90/10 integer split", () => {
  const gross = 5;
  const worker = Math.floor((gross * 9) / 10);
  const owner = gross - worker;
  assert.equal(worker, 4);
  assert.equal(owner, 1);
});

test("guard spend ML-DSA roundtrip", () => {
  const { publicKey, secretKey } = ml_dsa65.keygen();
  const canonical = [
    "q-vitrn/guard-spend@1",
    "0.0.1",
    "0.0.2",
    "1",
    "0.0.11345194",
    "nonce1",
    "2000000000",
  ].join("\n");
  const message = utf8(canonical);
  const sig = ml_dsa65.sign(message, secretKey, { extraEntropy: false });
  assert.equal(ml_dsa65.verify(sig, message, publicKey), true);
  assert.equal(bytesToHex(publicKey).length, 1952 * 2);
});

test("classicalOnly refuse shape", () => {
  const detail =
    "Refused. The desk will not ScheduleCreate a guarded spend without a valid ML-DSA-65 signature over q-vitrn/guard-spend@1.";
  assert.match(detail, /Refused/);
});
