// @ts-nocheck
// Regression for audit H2 (Action Guard): an attacker who signs a package with their own FROST and
// category-5 keys must fail, even on a DENIED action, and swapping signatures must break the digest.
import assert from "node:assert/strict";
import test from "node:test";
import { packageForAction, seedDesk, verifyPackage } from "../actionguard/core.mjs";
import { dealQuorum, signQuorum } from "../actionguard/frost.mjs";
import { dealPq, signPq } from "../actionguard/pq.mjs";
import { createTrustRoot } from "../trust/trust.mjs";

test("Action Guard refuses attacker-keyed quorum and dual signatures (H2)", () => {
  const desk = seedDesk();
  for (const action of desk.actions) {
    const pack = packageForAction(desk, action.id);
    if (!pack?.patchDigest) continue;
    const forged = { ...pack, frost: signQuorum(dealQuorum(), pack.patchDigest), pq: signPq(dealPq(), pack.patchDigest) };
    const after = verifyPackage(forged, desk.trust).checks;
    assert.equal(after.frost_quorum, false, `${action.id} attacker FROST accepted`);
    assert.equal(after.pq_dual, false, `${action.id} attacker dual signature accepted`);
    assert.equal(after.package_integrity, false, `${action.id} signature swap left the digest intact`);
    // A trust root the attacker made themselves is refused because the owner fingerprint differs.
    const fake = createTrustRoot("attacker", []);
    const withFakeRoot = verifyPackage(forged, { root: fake.root, ownerFingerprint: desk.trust.ownerFingerprint }).checks;
    assert.equal(withFakeRoot.frost_quorum || withFakeRoot.pq_dual, false);
    // No trust root at all is refused.
    assert.equal(verifyPackage(pack).checks.pq_dual, false);
  }
});
