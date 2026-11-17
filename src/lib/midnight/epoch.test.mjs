import assert from "node:assert/strict";
import test from "node:test";
import { epochCheck, epochPublicCheck, epochSeal } from "./epoch.mjs";

test("epoch seal needs every family, and a flipped KEM ciphertext fails the wrap", () => {
  const cut = epochSeal("epoch one");
  const ok = epochCheck(cut.publicSeal, cut.live);
  assert.equal(ok.mlDsa65, true);
  assert.equal(ok.slhDsaSha2_128s, true);
  assert.equal(ok.mlKem768, true);
  assert.equal(ok.wots, true);
  assert.equal(epochCheck(cut.publicSeal, cut.live, "lattice").mlDsa65, false);
  assert.equal(epochCheck(cut.publicSeal, cut.live, "slh").slhDsaSha2_128s, false);
  assert.equal(epochCheck(cut.publicSeal, cut.live, "kem").mlKem768, false);
  assert.equal(epochCheck(cut.publicSeal, cut.live, "wots").wots, false);
  const open = epochPublicCheck(cut.publicSeal);
  assert.equal(open.statementMatches, true);
  assert.equal(open.mlDsa65, true);
  assert.equal(open.wots, true);
  assert.equal(JSON.stringify(cut.publicSeal).includes(Buffer.from(cut.live.kemSecret).toString("hex")), false);
});
