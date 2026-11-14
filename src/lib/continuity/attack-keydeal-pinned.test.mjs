// Regression: key-deal signer keys were carried in the pack and trusted from it. Now the opener pins them in its
// trust root when the contributions arrive; a pack re-signed with other keys is refused under that trust.
import assert from "node:assert/strict";
import test from "node:test";
import { ml_kem768 } from "@noble/post-quantum/ml-kem.js";
import { dkgBody, dkgContribute, dkgJoint, dkgOpen, finishDkg, pinKeyDeal, reSignedDkg, signDkgMl, signDkgSlh, verifyDkg } from "./dkg.mjs";
import { foreignTrust } from "../trust/trust.mjs";

test("key-deal signers are pinned; re-signed packs and other owners' roots are refused", async () => {
  const holders = [1, 2, 3].map((index) => ({ index, ...ml_kem768.keygen() }));
  const cards = holders.map((h) => ({ index: h.index, publicKey: h.publicKey }));
  const made = holders.map((h) => dkgContribute(h.index, cards));
  const contribs = made.map((m) => m.contribution);
  const joints = holders.map((h, i) => dkgJoint(made[i].local, contribs, h.secretKey));
  const pinned = pinKeyDeal(contribs);
  assert.equal(pinned.ok, true);
  const drafted = await dkgBody("pinned key deal note", [joints[0], joints[1]], contribs, joints.map((j) => ({ index: j.index, shareHash: j.shareHash })));
  const pack = finishDkg(drafted.body, signDkgMl(drafted.body, made[0].local), signDkgSlh(drafted.body, made[1].local)).pack;

  const loose = verifyDkg(pack);
  assert.equal(loose.ok, true);
  assert.equal(loose.assurance, "self-consistent only");
  const good = await dkgOpen(pack, [joints[1], joints[2]], pinned.trust);
  assert.equal(good.ok, true, good.detail);
  assert.equal(good.pinned, true);
  assert.match(good.detail, /pinned by trust root/);

  const forged = reSignedDkg(pack);
  assert.equal(verifyDkg(forged).ok, true, "re-signed pack is self-consistent");
  const refused = await dkgOpen(forged, [joints[1], joints[2]], pinned.trust);
  assert.equal(refused.ok, false);
  assert.equal(refused.detail, "key-deal signer keys are not pinned in your trust root");
  assert.equal(verifyDkg(pack, foreignTrust()).ok, false);
  const tamperedRoot = { ...pinned.trust, root: { ...pinned.trust.root, pins: [...pinned.trust.root.pins, { purpose: "key-deal/ML-DSA-65", algorithm: "ML-DSA-65", fingerprint: "sha384:00" }] } };
  assert.equal(verifyDkg(pack, tamperedRoot).ok, false, "an edited trust root does not verify");
  assert.equal(pinKeyDeal([contribs[2]]).ok, false);
});
