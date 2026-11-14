// Regression: Action Guard's FROST key came from one trusted dealer that held the group secret.
// Now three participants run FROST KeyGen (Feldman-checked shares + Schnorr proof of knowledge); no one holds the secret.
import assert from "node:assert/strict";
import test from "node:test";
import { FROST_DKG, dealQuorum, dkgFinish, dkgRound1, dkgRound2, quorumWithCount, rogueRound1, signQuorum, verifyQuorum } from "./frost.mjs";

const signers = { min: 2, max: 3 };

test("DKG quorum signs 2-of-3; one signer refused; every pair agrees on the group key", () => {
  const deal = dealQuorum();
  assert.equal(deal.deal, FROST_DKG);
  assert.equal(Object.keys(deal.secretShares).length, 3);
  const proof = signQuorum(deal, "sha384:dkg-patch");
  assert.equal(proof.deal, FROST_DKG);
  assert.equal(verifyQuorum(proof, "sha384:dkg-patch"), true);
  assert.equal(verifyQuorum(proof, "sha384:other"), false);
  assert.equal(quorumWithCount(deal, "x", 1).ok, false);
  const three = quorumWithCount(deal, "sha384:three", 3);
  assert.equal(three.ok, true);
  assert.equal(verifyQuorum(three.proof, "sha384:three"), true);
  assert.ok(three.proof);
  assert.equal(three.proof?.groupPublicKey, proof.groupPublicKey);
});

test("rogue proof of knowledge and a bad share are refused", () => {
  const r1 = [1, 2, 3].map((i) => dkgRound1(i, signers, "ctx"));
  const pkgs = r1.map((x) => x.package);
  const rogue = [pkgs[0], rogueRound1(pkgs[1], pkgs[2]), pkgs[2]];
  assert.throws(() => dkgRound2(r1[0].secret, rogue), /proof of knowledge refused/);
  const otherContext = [1, 2, 3].map((i) => dkgRound1(i, signers, "other")).map((x) => x.package);
  assert.throws(() => dkgRound2(r1[0].secret, [pkgs[0], otherContext[1], pkgs[2]]), /proof of knowledge refused/);
  const out = r1.map((x) => dkgRound2(x.secret, pkgs));
  const id1 = pkgs[0].identifier;
  const inbox = { [pkgs[1].identifier]: out[1][id1], [pkgs[2].identifier]: Uint8Array.from(out[2][id1]) };
  inbox[pkgs[2].identifier][31] ^= 1;
  assert.throws(() => dkgFinish(r1[0].secret, pkgs, inbox), /Feldman check refused/);
});
