import test from "node:test";
import assert from "node:assert/strict";
import { createGuardianIdentity, createOwnerPack, openPackWithOwnerKey, resignWithOwnKeys, verifyBundle } from "./envelope.mjs";

// Steering t278u: the ML-DSA-65 recovery pack verified under the keys it carries.
// An attacker who re-signs the envelope with fresh keys and swaps them into the carried registry
// still gets a "self-consistent only" pass, but a verifier holding the owner's trust root refuses it.
test("recovery envelope: carried-key swap is refused when the signer is pinned; unpinned pass is labelled", async () => {
  const cards = [1, 2, 3].map((index) => createGuardianIdentity(index).publicCard);
  const owner = await createOwnerPack("pinned-envelope-canary", cards);
  assert.equal(owner.ok, true);
  const honest = verifyBundle({ envelope: owner.publicPack.envelope }, owner.trust);
  assert.equal(honest.ok, true);
  assert.equal(honest.assurance, "pinned");
  const bare = verifyBundle({ envelope: owner.publicPack.envelope });
  assert.equal(bare.ok, true);
  assert.equal(bare.assurance, "self-consistent only");
  assert.match(bare.detail, /self-consistent only/);

  const swapped = resignWithOwnKeys(owner.publicPack.envelope);
  assert.equal(verifyBundle({ envelope: swapped }).ok, true, "the attack still passes a carried-key check");
  const refused = verifyBundle({ envelope: swapped }, owner.trust);
  assert.equal(refused.ok, false);
  assert.match(refused.detail, /not pinned/);

  const swappedPack = { ...owner.publicPack, envelope: swapped };
  const open = openPackWithOwnerKey(swappedPack, owner.ownerKey, undefined, owner.trust);
  assert.equal(open.ok, false);
  const openGood = openPackWithOwnerKey(owner.publicPack, owner.ownerKey, undefined, owner.trust);
  assert.equal(openGood.ok, true);
  assert.equal(openGood.assurance, "pinned");
  assert.equal(JSON.stringify(owner.publicPack).includes(owner.trust.ownerFingerprint), false, "the pack does not carry the trust root");
});
