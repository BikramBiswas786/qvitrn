import assert from "node:assert/strict";
import test from "node:test";
import { publicStatement, token2Demo } from "./token2.mjs";
import { conformanceVector } from "./ledger.mjs";

test("qvitrn-token-2 checks ML-DSA-65 and does not claim Pretzel or mainnet", () => {
  const demo = token2Demo();
  assert.equal(demo.paid, true);
  assert.equal(demo.oneSignature, "ed25519");
  assert.equal(demo.minted, true);
  assert.equal(demo.anchored, true);
  assert.equal(demo.lot, true);
  assert.equal(demo.content, "content");
  assert.equal(demo.pretzel, "not-linked");
  assert.equal(demo.compactVerifiesMlDsa65, false);
  assert.equal(publicStatement().includes("not mainnet"), true);
  assert.equal(publicStatement().includes("first"), false);
});

test("qvitrn-token-1 vector is unchanged", () => {
  assert.equal(conformanceVector().stateHashAfterBoth, "ebf807a8729ac1553963b60f384261f830830a60b5cf7b30f5e4c3c00b751512");
});
