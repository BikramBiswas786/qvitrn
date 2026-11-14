// Regression for audit M1 (PoC dkg-feldman.mjs): a contributor sends guardian 1 a garbage value share with a
// valid-looking check share. The old code checked a separate scalar and accepted it; now the combined share itself
// is checked against Pedersen commitments and the cheating contributor is refused before combine.
import assert from "node:assert/strict";
import test from "node:test";
import { gcm } from "@noble/ciphers/aes.js";
import { sha384 } from "@noble/hashes/sha2.js";
import { bytesToHex, randomBytes } from "@noble/hashes/utils.js";
import { ml_kem768 } from "@noble/post-quantum/ml-kem.js";
import { cheatingContribution, dkgBody, dkgContribute, dkgJoint, dkgOpen, finishDkg, signDkgMl, signDkgSlh } from "./dkg.mjs";

const unb64 = /** @param {any} [t] */ (t) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));
const b64 = /** @param {any} [u] */ (u) => btoa(String.fromCharCode(...u));

test("M1: a cheating contributor is refused; only verified shares are combined", async () => {
  const holders = [1, 2, 3].map((index) => ({ index, ...ml_kem768.keygen() }));
  const cards = holders.map((h) => ({ index: h.index, publicKey: h.publicKey }));
  const made = holders.map((h) => dkgContribute(h.index, cards));

  // The PoC's exact move: keep the second half of the box (check/blind), replace the value half.
  const evil = structuredClone(made[1].contribution);
  const box = evil.boxes.find(/** @param {any} [b] */ (b) => b.to === 1);
  const shared = ml_kem768.decapsulate(unb64(box.kem), holders[0].secretKey);
  const body = gcm(shared, unb64(box.nonce)).decrypt(unb64(box.cipher)).subarray(0, 64);
  const forged = new Uint8Array(64);
  forged.set(randomBytes(32), 0);
  forged.set(body.subarray(32), 32);
  const digest = sha384(forged);
  const wrapped = new Uint8Array(112);
  wrapped.set(forged, 0);
  wrapped.set(digest, 64);
  const enc = ml_kem768.encapsulate(holders[0].publicKey);
  const nonce = randomBytes(12);
  Object.assign(box, { kem: b64(enc.cipherText), nonce: b64(nonce), cipher: b64(gcm(enc.sharedSecret, nonce).encrypt(wrapped)), shareHash: bytesToHex(digest) });
  const contribs = [made[0].contribution, evil, made[2].contribution];
  const refused = dkgJoint(made[0].local, contribs, holders[0].secretKey);
  assert.equal(refused.ok, false);
  assert.equal(refused.detail, "Pedersen check refused this share");
  assert.equal(dkgJoint(made[0].local, [made[0].contribution, cheatingContribution(made[1].contribution, holders[0].publicKey), made[2].contribution], holders[0].secretKey).ok, false);

  // Honest run: every pair opens; a joint share with a forged blinding value is refused at open.
  const honest = made.map((m) => m.contribution);
  const joints = holders.map((h, i) => dkgJoint(made[i].local, honest, h.secretKey));
  assert.ok(joints.every((j) => j.ok));
  const drafted = await dkgBody("secret dkg note!!", [joints[0], joints[1]], honest, joints.map((j) => ({ index: j.index, shareHash: j.shareHash })));
  assert.equal(drafted.ok, true, drafted.detail);
  const pack = finishDkg(drafted.body, signDkgMl(drafted.body, made[0].local), signDkgSlh(drafted.body, made[1].local)).pack;
  for (const pair of [[0, 1], [1, 2], [0, 2]]) {
    const opened = await dkgOpen(pack, pair.map((i) => joints[i]));
    assert.equal(opened.ok, true, `${pair} ${opened.detail}`);
  }
  const badBlind = { ...joints[0], jointBlind: joints[1].jointBlind };
  assert.equal((await dkgOpen(pack, [badBlind, joints[2]])).detail, "Pedersen check refused this share");
  assert.equal(JSON.stringify(pack).includes("jointShare"), false);
});
