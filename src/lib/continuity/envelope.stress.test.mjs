import assert from "node:assert/strict";
import test from "node:test";
import { ml_kem768 } from "@noble/post-quantum/ml-kem.js";
import {
  applySpentLog,
  authorizeFromOwner,
  authorizeOnSession,
  claimantOpenFromPack,
  createClaimant,
  createGuardianIdentity,
  createOwnerPack,
  createSession,
  openPackWithOwnerKey,
  recoverWithReleases,
  releaseFromIdentity,
  releaseShare,
  revokeAndReshare,
  revokeGuardianAndReshare,
  settleRecovery,
  spentLogFromReleases,
  verifyBundle,
  verifyRecoveryReceipt,
} from "./envelope.mjs";

const SECRET = "canary-secret-do-not-publish-9f3a";

/** @param {string} value */
function unb64(value) {
  const raw = atob(value);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

/** @param {any} [owner] @param {any} [publicKey] */
function ticketFor(owner, publicKey) {
  const auth = authorizeFromOwner(owner.ownerSigning, owner.publicPack, publicKey);
  assert.equal(auth.ok, true, auth.detail);
  return auth.auth;
}

/** @param {any} [identity] @param {any} [owner] @param {any} [publicKey] @param {any} [auth] */
function releaseTo(identity, owner, publicKey, auth) {
  return releaseFromIdentity(identity, owner.publicPack, publicKey, auth ?? ticketFor(owner, publicKey));
}

async function sealed(plaintext = SECRET) {
  const made = [1, 2, 3].map((index) => createGuardianIdentity(index));
  const cards = made.map((item) => item.publicCard);
  const owner = await createOwnerPack(plaintext, cards);
  assert.equal(owner.ok, true, owner.detail);
  return { made, cards, owner };
}

test("public pack does not carry the file text", async () => {
  const { owner } = await sealed();
  const wire = JSON.stringify(owner.publicPack);
  assert.equal(wire.includes(SECRET), false);
  assert.equal(wire.includes("secretKey"), false);
  assert.equal(wire.includes(owner.ownerSigning.dsaSkB64), false);
  assert.match(owner.publicPack.plaintextCommitment, /^sha384:[0-9a-f]{96}$/);
  const primary = openPackWithOwnerKey(owner.publicPack, owner.ownerKey);
  assert.equal(primary.ok, true);
  assert.equal(primary.plaintext, SECRET);
});

test("cards in any order, duplicate cards, and a secret on a card fail closed", async () => {
  const { cards } = await sealed("order-canary");
  const shuffled = await createOwnerPack("order-canary", [cards[2], cards[0], cards[1]]);
  assert.equal(shuffled.ok, true, shuffled.detail);
  assert.equal(JSON.stringify(shuffled.publicPack).includes("order-canary"), false);
  const duplicate = await createOwnerPack("order-canary", [cards[0], cards[0], cards[1]]);
  assert.equal(duplicate.ok, false);
  const leaked = await createOwnerPack("order-canary", [{ ...cards[0], secretKeyB64: "aaaa" }, cards[1], cards[2]]);
  assert.equal(leaked.ok, false);
  const wrongPrint = await createOwnerPack("order-canary", [{ ...cards[0], fingerprint: `sha384:${"ab".repeat(16)}` }, cards[1], cards[2]]);
  assert.equal(wrongPrint.ok, false);
});

test("threshold, replay, same guardian twice, and garbage releases fail closed", async () => {
  const { made, owner } = await sealed();
  const claimant = createClaimant();
  const pk = unb64(claimant.publicCard.publicKeyB64);
  const sk = unb64(claimant.secretKeyB64);
  const auth = ticketFor(owner, pk);
  assert.equal(releaseFromIdentity(made[0].identity, owner.publicPack, pk).ok, false);
  const attacker = ml_kem768.keygen();
  assert.equal(releaseFromIdentity(made[0].identity, owner.publicPack, attacker.publicKey, auth).ok, false);
  const first = releaseTo(made[0].identity, owner, pk, auth);
  const second = releaseTo(made[1].identity, owner, pk, auth);
  const third = releaseTo(made[2].identity, owner, pk, auth);
  assert.equal(first.ok, true, first.detail);
  assert.equal((await claimantOpenFromPack(owner.publicPack, [first], sk)).ok, false);
  assert.equal((await claimantOpenFromPack(owner.publicPack, [first, first], sk)).ok, false);
  const again = releaseTo(made[0].identity, owner, pk, auth);
  assert.equal(again.ok, false);
  assert.equal((await claimantOpenFromPack(owner.publicPack, [first, again], sk)).ok, false);
  const reversed = await claimantOpenFromPack(owner.publicPack, [second, first], sk);
  assert.equal(reversed.ok, true);
  assert.equal(reversed.plaintext, SECRET);
  const otherPair = await claimantOpenFromPack(owner.publicPack, [third, second], sk);
  assert.equal(otherPair.ok, true);
  const wrong = ml_kem768.keygen();
  assert.equal((await claimantOpenFromPack(owner.publicPack, [first, second], wrong.secretKey)).ok, false);
  const garbage = await claimantOpenFromPack(owner.publicPack, [{ ok: true, index: 1 }, { ok: true, index: 9, kemCiphertext: "!!!!" }], sk);
  assert.equal(garbage.ok, false);
  const flipped = { ...second, index: 3 };
  assert.equal((await claimantOpenFromPack(owner.publicPack, [first, flipped], sk)).ok, false);
  const otherFile = await sealed("other-file-canary");
  const foreignPk = unb64(createClaimant().publicCard.publicKeyB64);
  const foreign = releaseTo(otherFile.made[1].identity, otherFile.owner, pk, ticketFor(otherFile.owner, pk));
  assert.equal(foreign.ok, true);
  assert.equal((await claimantOpenFromPack(owner.publicPack, [first, foreign], sk)).ok, false);
  assert.equal(foreignPk.length > 0, true);
});

test("unicode, empty, and a long file round-trip without publishing the text", async () => {
  for (const plaintext of ["", "नदी", "x".repeat(64 * 1024)]) {
    const { made, owner } = await sealed(plaintext);
    const wire = JSON.stringify(owner.publicPack);
    assert.equal(wire.includes("expectedPlaintext"), false);
    if (plaintext.length > 0) assert.equal(wire.includes(plaintext.slice(0, 24)), false);
    const claimant = createClaimant();
    const pk = unb64(claimant.publicCard.publicKeyB64);
    const auth = ticketFor(owner, pk);
    const opened = await claimantOpenFromPack(
      owner.publicPack,
      [releaseTo(made[0].identity, owner, pk, auth), releaseTo(made[2].identity, owner, pk, auth)],
      unb64(claimant.secretKeyB64),
    );
    assert.equal(opened.ok, true, opened.detail);
    assert.equal(opened.plaintext, plaintext);
  }
});

test("a tampered envelope and a bad primary key do not open", async () => {
  const session = await createSession("tamper-canary");
  const bundle = { envelope: session.envelopes[0] };
  assert.equal(verifyBundle(bundle).ok, true);
  const broken = structuredClone(bundle);
  broken.envelope.signatures.mlDsa65.value = `${broken.envelope.signatures.mlDsa65.value.slice(0, -2)}aa`;
  assert.equal(verifyBundle(broken).ok, false);
  const claimant = ml_kem768.keygen();
  const auth = authorizeOnSession(session, claimant.publicKey);
  const one = releaseShare(session, 1, claimant.publicKey, auth.auth);
  const two = releaseShare(session, 2, claimant.publicKey, auth.auth);
  const bad = { ...two, wrappedShare: `${two.wrappedShare.slice(0, -4)}AAAA` };
  assert.equal((await recoverWithReleases(session, [one, bad], claimant.secretKey)).ok, false);
  const opened = await recoverWithReleases(session, [one, two], claimant.secretKey);
  assert.equal(opened.ok, true);
  assert.equal(opened.plaintext, "tamper-canary");
});

test("owner-dealt reshare kills old releases and keeps the file digest", async () => {
  const { made, owner } = await sealed("reshare-pack");
  const claimant = createClaimant();
  const pk = unb64(claimant.publicCard.publicKeyB64);
  const sk = unb64(claimant.secretKeyB64);
  const auth = ticketFor(owner, pk);
  const left = releaseTo(made[0].identity, owner, pk, auth);
  const right = releaseTo(made[1].identity, owner, pk, auth);
  assert.equal((await claimantOpenFromPack(owner.publicPack, [left, right], sk)).ok, true);
  const replacement = createGuardianIdentity(3);
  const deal = await revokeGuardianAndReshare(owner.publicPack, owner.ownerKey, owner.ownerSigning, replacement.publicCard);
  assert.equal(deal.ok, true, deal.detail);
  assert.equal(deal.notDkg, true);
  assert.equal(deal.notFeldmanVss, true);
  assert.equal(deal.publicPack.envelope.packageDigest, owner.publicPack.envelope.packageDigest);
  assert.equal(deal.publicPack.envelope.epoch, owner.publicPack.envelope.epoch + 1);
  assert.equal(JSON.stringify(deal.publicPack).includes(owner.ownerSigning.dsaSkB64), false);
  const stale = await claimantOpenFromPack(deal.publicPack, [left, right], sk);
  assert.equal(stale.ok, false);
  const next = ticketFor({ ...owner, publicPack: deal.publicPack }, pk);
  const nextLeft = releaseTo(made[0].identity, { ...owner, publicPack: deal.publicPack }, pk, next);
  const nextRight = releaseTo(made[1].identity, { ...owner, publicPack: deal.publicPack }, pk, next);
  const rebound = await claimantOpenFromPack(deal.publicPack, [nextLeft, nextRight], sk);
  assert.equal(rebound.ok, true, rebound.detail);
  assert.equal(rebound.plaintext, "reshare-pack");
  const clonedDeal = JSON.parse(JSON.stringify(deal.publicPack));
  assert.equal(JSON.stringify(deal.publicPack).includes("padB64"), false);
  assert.equal((await claimantOpenFromPack(clonedDeal, [nextLeft, nextRight], sk)).detail, "epoch pad missing or wrong");
  assert.equal((await claimantOpenFromPack(clonedDeal, [nextLeft, nextRight], sk, undefined, deal.epochPad)).detail, "epoch beacon missing or wrong");
  assert.equal((await claimantOpenFromPack(clonedDeal, [nextLeft, nextRight], sk, undefined, deal.epochPad, deal.epochBeacon)).detail, "epoch witness missing or wrong");
  assert.equal((await claimantOpenFromPack(clonedDeal, [nextLeft, nextRight], sk, undefined, deal.epochPad, deal.epochBeacon, deal.epochWitness)).plaintext, "reshare-pack");
  const retired = releaseFromIdentity(made[2].identity, deal.publicPack, pk, next);
  assert.equal(retired.ok, false);
  const session = await createSession("reshare-session");
  const sessionKey = ml_kem768.keygen();
  const sessionAuth = authorizeOnSession(session, sessionKey.publicKey).auth;
  const beforeDigest = session.packageDigest;
  const a = releaseShare(session, 1, sessionKey.publicKey, sessionAuth);
  const b = releaseShare(session, 2, sessionKey.publicKey, sessionAuth);
  assert.equal((await recoverWithReleases(session, [a, b], sessionKey.secretKey)).ok, true);
  const moved = await revokeAndReshare(session, 3);
  assert.equal(moved.ok, true);
  assert.equal(session.packageDigest, beforeDigest);
  assert.equal((await recoverWithReleases(session, [a, b], sessionKey.secretKey)).ok, false);
});

test("settlement receipt keeps the digest, kills old releases on the new epoch, and does not recall the old envelope", async () => {
  const { made, owner } = await sealed("settle-canary");
  const claimant = createClaimant();
  const pk = unb64(claimant.publicCard.publicKeyB64);
  const sk = unb64(claimant.secretKeyB64);
  const auth = ticketFor(owner, pk);
  const left = releaseTo(made[0].identity, owner, pk, auth);
  const right = releaseTo(made[1].identity, owner, pk, auth);
  const settled = await settleRecovery(owner.publicPack, [left, right], sk);
  assert.equal(settled.ok, true, settled.detail);
  assert.equal(settled.publicPack.envelope.packageDigest, owner.publicPack.envelope.packageDigest);
  assert.equal(settled.publicPack.envelope.ciphertext, owner.publicPack.envelope.ciphertext);
  assert.equal(settled.plaintext, "settle-canary");
  assert.equal(JSON.stringify(settled.publicPack).includes(settled.ownerSigning.dsaSkB64), false);
  assert.equal((await claimantOpenFromPack(settled.publicPack, [left, right], sk)).ok, false);
  const still = await claimantOpenFromPack(owner.publicPack, [left, right], sk);
  assert.equal(still.ok, true);
  assert.equal(still.plaintext, "settle-canary");
  const copied = JSON.parse(JSON.stringify(owner.publicPack));
  const bare = await claimantOpenFromPack(copied, [left, right], sk);
  assert.equal(bare.ok, false);
  assert.equal(bare.detail, "epoch pad missing or wrong");
  const withPad = await claimantOpenFromPack(copied, [left, right], sk, undefined, owner.epochPad);
  assert.equal(withPad.detail, "epoch beacon missing or wrong");
  const withBoth = await claimantOpenFromPack(copied, [left, right], sk, undefined, owner.epochPad, owner.epochBeacon);
  assert.equal(withBoth.detail, "epoch witness missing or wrong");
  const withWitness = await claimantOpenFromPack(copied, [left, right], sk, undefined, owner.epochPad, owner.epochBeacon, owner.epochWitness);
  assert.equal(withWitness.ok, true, withWitness.detail);
  assert.equal(withWitness.plaintext, "settle-canary");
  const wrongPad = await claimantOpenFromPack(copied, [left, right], sk, undefined, new Uint8Array(32));
  assert.equal(wrongPad.ok, false);
  assert.equal(openPackWithOwnerKey(copied, owner.ownerKey).ok, true);
  const refused = await claimantOpenFromPack(owner.publicPack, [left, right], sk, settled.publicPack);
  assert.equal(refused.ok, false);
  assert.equal(refused.detail, "this envelope was superseded. The successor is the current pack.");
  const checked = verifyRecoveryReceipt(settled.receipt, settled.publicPack);
  assert.equal(checked.ok, true, checked.detail);
  const swapped = verifyRecoveryReceipt({ ...settled.receipt, spentNonce: "other" }, settled.publicPack);
  assert.equal(swapped.ok, false);
  const holder = openPackWithOwnerKey(settled.publicPack, settled.ownerKey);
  assert.equal(holder.ok, true, holder.detail);
  assert.equal(holder.plaintext, "settle-canary");
  const nextAuth = ticketFor({ ...owner, ownerSigning: settled.ownerSigning, publicPack: settled.publicPack }, pk);
  const nextLeft = releaseTo(made[0].identity, { ...owner, publicPack: settled.publicPack }, pk, nextAuth);
  const nextRight = releaseTo(made[2].identity, { ...owner, publicPack: settled.publicPack }, pk, nextAuth);
  const settledCopy = JSON.parse(JSON.stringify(settled.publicPack));
  assert.equal(JSON.stringify(settled.publicPack).includes("padB64"), false);
  assert.equal(settled.epochPad?.type, "qv-epoch-pad@1");
  assert.equal((await claimantOpenFromPack(settledCopy, [nextLeft, nextRight], sk)).detail, "epoch pad missing or wrong");
  assert.equal((await claimantOpenFromPack(settledCopy, [nextLeft, nextRight], sk, undefined, owner.epochPad)).ok, false);
  assert.equal((await claimantOpenFromPack(settledCopy, [nextLeft, nextRight], sk, undefined, settled.epochPad)).detail, "epoch beacon missing or wrong");
  assert.equal((await claimantOpenFromPack(settledCopy, [nextLeft, nextRight], sk, undefined, settled.epochPad, settled.epochBeacon)).detail, "epoch witness missing or wrong");
  assert.equal((await claimantOpenFromPack(settledCopy, [nextLeft, nextRight], sk, undefined, settled.epochPad, settled.epochBeacon, settled.epochWitness)).plaintext, "settle-canary");
  const rebound = await claimantOpenFromPack(settled.publicPack, [nextLeft, nextRight], sk);
  assert.equal(rebound.ok, true, rebound.detail);
});

test("a spent log blocks only the guardian who imports it", async () => {
  const { made, owner } = await sealed("spent-log-canary");
  const claimant = createClaimant();
  const pk = unb64(claimant.publicCard.publicKeyB64);
  const auth = ticketFor(owner, pk);
  const left = releaseTo(made[0].identity, owner, pk, auth);
  assert.equal(left.ok, true, left.detail);
  const logged = spentLogFromReleases([left]);
  assert.equal(logged.ok, true);
  const copy = structuredClone(made[0].identity);
  delete copy.spentAuth;
  assert.equal(releaseFromIdentity(copy, owner.publicPack, pk, auth).ok, true);
  const twin = structuredClone(made[0].identity);
  delete twin.spentAuth;
  const applied = applySpentLog(twin, logged.log);
  assert.equal(applied.ok, true);
  assert.equal(applied.added, 1);
  assert.equal(releaseFromIdentity(twin, owner.publicPack, pk, auth).ok, false);
  const other = structuredClone(made[1].identity);
  delete other.spentAuth;
  assert.equal(applySpentLog(other, logged.log).added, 0);
  assert.equal(releaseFromIdentity(other, owner.publicPack, pk, auth).ok, true);
});

test("a tampered public pack is not opened and is not reshared", async () => {
  const { made, owner } = await sealed("tamper-canary");
  const opened = openPackWithOwnerKey(owner.publicPack, owner.ownerKey);
  assert.equal(opened.ok, true, opened.detail);
  const broken = structuredClone(owner.publicPack);
  const guardian = broken.envelope.registry.find(/** @param {any} [item] */ (item) => item.keyId === "guardian-2");
  guardian.publicKey = made[0].publicCard.publicKeyB64;
  assert.equal(openPackWithOwnerKey(broken, owner.ownerKey).ok, false);
  const reshared = await revokeGuardianAndReshare(broken, owner.ownerKey, owner.ownerSigning, made[2].publicCard);
  assert.equal(reshared.ok, false);
  const claimant = createClaimant();
  const pk = unb64(claimant.publicCard.publicKeyB64);
  const sk = unb64(claimant.secretKeyB64);
  const auth = ticketFor(owner, pk);
  const left = releaseTo(made[0].identity, owner, pk, auth);
  const right = releaseTo(made[1].identity, owner, pk, auth);
  assert.equal((await claimantOpenFromPack(broken, [left, right], sk)).ok, false);
  assert.equal((await claimantOpenFromPack(owner.publicPack, [left, right], sk)).plaintext, "tamper-canary");
});
