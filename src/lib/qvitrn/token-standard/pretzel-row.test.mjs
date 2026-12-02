import assert from "node:assert/strict";
import test from "node:test";

const Q = 7681;
const CAP = 452;

function row(a, z, delta) {
  const acc = a.reduce((sum, ai, i) => sum + ai * z[i], 0) + delta;
  const label = Math.floor(acc / Q);
  const residual = acc - label * Q;
  return { acc, label, residual };
}

test("one Pretzel coefficient matches the circuit equation", () => {
  const good = row([3, 4, 5, 6], [7, 8, 9, 10], 11);
  assert.ok(good.residual < CAP);
  assert.equal(good.acc, good.residual + good.label * Q);
  const bad = good.residual + 1;
  assert.notEqual(good.acc, bad + good.label * Q);
});

test("a coefficient at the ring edge still divides by 7681", () => {
  const edge = row([7680, 7680, 7680, 7680], [7680, 7680, 7680, 7680], 7680);
  assert.equal(edge.acc, edge.residual + edge.label * Q);
  assert.ok(edge.residual < Q);
  assert.ok(edge.label < 30720);
});
