// A swapped gN mN label used to reconstruct a different secret with ok:true,
// because the share list hashed the bytes and ignored the label.
import assert from "node:assert/strict";
import test from "node:test";
import { randomBytes } from "@noble/hashes/utils.js";
import { dealCapsule, openCapsule } from "./capsule.mjs";
import { openNote, sealNote } from "./lattice.mjs";

/** @param {any} [left] @param {any} [right] */
function same(left, right) {
  if (!left || !right || left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i += 1) diff |= left[i] ^ right[i];
  return diff === 0;
}

test("a swapped seed-split label does not return a secret", async () => {
  const secret = randomBytes(32);
  const dealt = await dealCapsule(secret);
  assert.equal(dealt.ok, true, dealt.detail);
  const swapped = dealt.lines[0].replace(" g1 m1 ", " g3 m3 ");
  const relabeled = await openCapsule([swapped, dealt.lines[3], dealt.lines[4], dealt.lines[6]], dealt.pack, dealt.trust);
  assert.equal(relabeled.ok, false);
  assert.equal(relabeled.detail, "share is not in this capsule");
  const honest = await openCapsule([dealt.lines[0], dealt.lines[1], dealt.lines[3], dealt.lines[4]], dealt.pack, dealt.trust);
  assert.equal(honest.ok, true, honest.detail);
  assert.equal(same(honest.secret, secret), true);
});

test("a lattice note opened under someone else's trust root is refused", () => {
  const mine = sealNote("note-stays-shut");
  const theirs = sealNote("other-desk");
  assert.equal(mine.ok, true, mine.detail);
  assert.equal(openNote(mine.vault, mine.holder, theirs.trust).detail, "signing key is not pinned in your trust root");
  assert.equal(openNote(mine.vault, mine.holder).ok, false);
  const opened = openNote(mine.vault, mine.holder, mine.trust);
  assert.equal(opened.ok, true, opened.detail);
  assert.equal(opened.plaintext, "note-stays-shut");
  assert.equal(JSON.stringify(mine.vault).includes("ownerFingerprint"), false);
});
