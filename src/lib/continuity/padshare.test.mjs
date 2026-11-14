import assert from "node:assert/strict";
import test from "node:test";
import { claimantOpenFromPack, createClaimant, createGuardianIdentity, createOwnerPack, authorizeFromOwner, releaseFromIdentity, openPackWithOwnerKey, settleRecovery } from "./envelope.mjs";

/** @param {string} value */
function unb64(value) {
  const raw = atob(value);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

test("one pad share does not open a copied envelope and the pad alone does not either", async () => {
  const made = [1, 2, 3].map((index) => createGuardianIdentity(index));
  const owner = await createOwnerPack("pad-share-canary", made.map((item) => item.publicCard));
  assert.equal(owner.ok, true, owner.detail);
  assert.equal(owner.padShares.length, 3);
  assert.equal(owner.beaconShares.length, 3);
  assert.equal(JSON.stringify(owner.publicPack).includes(owner.padShares[0].shareB64), false);
  assert.equal(JSON.stringify(owner.publicPack).includes(owner.beaconShares[0].shareB64), false);
  const claimant = createClaimant();
  const pk = unb64(claimant.publicCard.publicKeyB64);
  const sk = unb64(claimant.secretKeyB64);
  const auth = authorizeFromOwner(owner.ownerSigning, owner.publicPack, pk);
  const left = releaseFromIdentity(made[0].identity, owner.publicPack, pk, auth.auth);
  const right = releaseFromIdentity(made[1].identity, owner.publicPack, pk, auth.auth);
  const copied = JSON.parse(JSON.stringify(owner.publicPack));
  const one = await claimantOpenFromPack(copied, [left, right], sk, undefined, [owner.padShares[0]], owner.epochBeacon);
  assert.equal(one.ok, false);
  assert.equal(one.detail, "epoch pad missing or wrong");
  const padOnly = await claimantOpenFromPack(copied, [left, right], sk, undefined, owner.epochPad);
  assert.equal(padOnly.detail, "epoch beacon missing or wrong");
  const beaconOnly = await claimantOpenFromPack(copied, [left, right], sk, undefined, undefined, owner.epochBeacon);
  assert.equal(beaconOnly.detail, "epoch pad missing or wrong");
  const two = await claimantOpenFromPack(copied, [left, right], sk, undefined, owner.padShares.slice(0, 2), owner.beaconShares.slice(0, 2), owner.witnessShares.slice(0, 2));
  assert.equal(two.ok, true, two.detail);
  assert.equal(two.plaintext, "pad-share-canary");
});

test("the new holder key refuses the earlier epoch and a saved pad does not open it", async () => {
  const made = [1, 2, 3].map((index) => createGuardianIdentity(index));
  const owner = await createOwnerPack("epoch-floor-canary", made.map((item) => item.publicCard));
  assert.equal(owner.ok, true, owner.detail);
  const claimant = createClaimant();
  const pk = unb64(claimant.publicCard.publicKeyB64);
  const sk = unb64(claimant.secretKeyB64);
  const auth = authorizeFromOwner(owner.ownerSigning, owner.publicPack, pk);
  const left = releaseFromIdentity(made[0].identity, owner.publicPack, pk, auth.auth);
  const right = releaseFromIdentity(made[1].identity, owner.publicPack, pk, auth.auth);
  const settled = await settleRecovery(owner.publicPack, [left, right], sk, owner.padShares.slice(0, 2), owner.beaconShares.slice(0, 2), owner.witnessShares.slice(0, 2));
  assert.equal(settled.ok, true, settled.detail);
  assert.equal(settled.ownerKey.minEpoch, 2);
  const refused = openPackWithOwnerKey(owner.publicPack, settled.ownerKey);
  assert.equal(refused.ok, false);
  assert.equal(refused.detail, "this owner key refuses an earlier epoch");
  assert.equal(openPackWithOwnerKey(owner.publicPack, owner.ownerKey).plaintext, "epoch-floor-canary");
  const oldPad = await claimantOpenFromPack(JSON.parse(JSON.stringify(owner.publicPack)), [left, right], sk, undefined, owner.epochPad);
  assert.equal(oldPad.detail, "epoch beacon missing or wrong");
  const oldBoth = await claimantOpenFromPack(JSON.parse(JSON.stringify(owner.publicPack)), [left, right], sk, undefined, owner.epochPad, owner.epochBeacon);
  assert.equal(oldBoth.detail, "epoch witness missing or wrong");
  const oldThree = await claimantOpenFromPack(JSON.parse(JSON.stringify(owner.publicPack)), [left, right], sk, undefined, owner.epochPad, owner.epochBeacon, owner.epochWitness);
  assert.equal(oldThree.plaintext, "epoch-floor-canary");
  const newWithOld = await claimantOpenFromPack(JSON.parse(JSON.stringify(settled.publicPack)), [left, right], sk, undefined, owner.epochPad, owner.epochBeacon);
  assert.equal(newWithOld.ok, false);
});
