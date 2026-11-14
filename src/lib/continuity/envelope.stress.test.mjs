import assert from "node:assert/strict";
import test from "node:test";
import { ml_kem768 } from "@noble/post-quantum/ml-kem.js";
import {
  claimantOpenFromPack,
  createClaimant,
  createGuardianIdentity,
  createOwnerPack,
  createSession,
  openPackWithOwnerKey,
  recoverWithReleases,
  releaseFromIdentity,
  releaseShare,
  verifyBundle,
} from "./envelope.mjs";

const SECRET = "canary-secret-do-not-publish-9f3a";

/** @param {string} value */
function unb64(value) {
  const raw = atob(value);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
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
  const first = releaseFromIdentity(made[0].identity, owner.publicPack, pk);
  const second = releaseFromIdentity(made[1].identity, owner.publicPack, pk);
  const third = releaseFromIdentity(made[2].identity, owner.publicPack, pk);
  assert.equal((await claimantOpenFromPack(owner.publicPack, [first], sk)).ok, false);
  assert.equal((await claimantOpenFromPack(owner.publicPack, [first, first], sk)).ok, false);
  const again = releaseFromIdentity(made[0].identity, owner.publicPack, pk);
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
  const foreign = releaseFromIdentity(otherFile.made[1].identity, otherFile.owner.publicPack, pk);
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
    const opened = await claimantOpenFromPack(
      owner.publicPack,
      [releaseFromIdentity(made[0].identity, owner.publicPack, pk), releaseFromIdentity(made[2].identity, owner.publicPack, pk)],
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
  const one = releaseShare(session, 1, claimant.publicKey);
  const two = releaseShare(session, 2, claimant.publicKey);
  const bad = { ...two, wrappedShare: `${two.wrappedShare.slice(0, -4)}AAAA` };
  assert.equal((await recoverWithReleases(session, [one, bad], claimant.secretKey)).ok, false);
  const opened = await recoverWithReleases(session, [one, two], claimant.secretKey);
  assert.equal(opened.ok, true);
  assert.equal(opened.plaintext, "tamper-canary");
});
