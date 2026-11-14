// Regression for audit H1: the qv-vault@4 recovery key must not follow from any published point.
// The attacker gets the public pack plus the discrete log of EVERY published Feldman point
// (we stand in for that oracle by reading the committed scalars from member shares).
import assert from "node:assert/strict";
import test from "node:test";
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha384 } from "@noble/hashes/sha2.js";
import { aeskw } from "@noble/ciphers/aes.js";
import { Fn, Point } from "../secp-compat.mjs";
import { openOwnShare, sealNote } from "./lattice.mjs";

const unb64 = /** @param {any} [t] */ (t) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));
const lagrange0 = /** @param {any} [pts] */ (pts) =>
  pts.reduce((/** @type {any} */ acc, /** @type {any} */ [x, y], /** @type {number} */ i) => {
    let l = Fn.ONE;
    pts.forEach((/** @type {any} */ [xj], /** @type {number} */ j) => {
      if (i !== j) l = Fn.mul(l, Fn.div(Fn.neg(Fn.create(BigInt(xj))), Fn.sub(Fn.create(BigInt(x)), Fn.create(BigInt(xj)))));
    });
    return Fn.add(acc, Fn.mul(y, l));
  }, Fn.ZERO);

test("public pack + all public points cannot open the lattice note (H1)", () => {
  const sealed = sealNote("TOP SECRET lattice note 42");
  assert.equal(sealed.ok, true);
  const pub = JSON.parse(JSON.stringify(sealed.vault));
  const env = pub.pack.envelope;
  const member = /** @param {any} [g] @param {any} [i] */ (g, i) => sealed.members.find((/** @type {any} */ m) => m.groupId === g && m.memberIndex === i);
  // Every committed scalar the oracle could return.
  const g1 = openOwnShare(member("devices", 1), sealed.vault.pack, sealed.trust).share.value;
  const g3 = openOwnShare(member("offline", 1), sealed.vault.pack, sealed.trust).share.value;
  const root = lagrange0([[1, g1], [3, g3]]);
  assert.ok(Point.BASE.multiply(root).equals(Point.fromBytes(unb64(env.feldman.group[0]))), "oracle stand-in matches the published point");
  const committed = [root, g1, g3];
  const published = [...env.feldman.group, ...Object.values(env.feldman.members).flat()].map((b) => Point.fromBytes(unb64(b)));
  for (const scalar of committed) {
    for (const label of ["recovery-root", "recovery-key"]) {
      const kek = hkdf(sha384, Fn.toBytes(scalar), unb64(env.recoveryWrap.salt), new TextEncoder().encode(["qv-lattice@2", env.vaultId, String(env.epoch), env.packageDigest, label].join("|")), 32);
      assert.throws(() => aeskw(kek).decrypt(unb64(env.recoveryWrap.wrappedDek)), `a published scalar opened the note via ${label}`);
    }
  }
  // The real key secret is not the discrete log of any published point.
  const keyShare1 = openOwnShare(member("devices", 1), sealed.vault.pack, sealed.trust).share.key;
  const keyShare3 = openOwnShare(member("offline", 1), sealed.vault.pack, sealed.trust).share.key;
  const keySecret = lagrange0([[1, keyShare1], [3, keyShare3]]);
  const kp = Point.BASE.multiply(keySecret);
  assert.ok(published.every((p) => !p.equals(kp)), "the key secret has a published point");
  assert.equal(env.recoveryWrap.keySource, "independent-shared-secret");
});
