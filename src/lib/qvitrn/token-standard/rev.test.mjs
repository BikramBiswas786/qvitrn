import assert from "node:assert/strict";
import test from "node:test";
import { revFamily } from "./rev.mjs";
import { conformanceVector } from "./ledger.mjs";

test("REV opens the same four profiles and does not cross them", () => {
  const rev = revFamily();
  assert.equal(rev.fungible, true);
  assert.equal(rev.nft, true);
  assert.equal(rev.data, true);
  assert.equal(rev.semi, true);
  assert.equal(rev.crossProfile, "profile");
  assert.equal(rev.badRev, "rev");
  assert.equal(rev.receipt, "opened-by-application");
});

test("the fungible vector is unchanged by REV", () => {
  const vector = conformanceVector();
  assert.equal(vector.stateHashAfterBoth, "ebf807a8729ac1553963b60f384261f830830a60b5cf7b30f5e4c3c00b751512");
});
