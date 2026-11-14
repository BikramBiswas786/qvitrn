import test from "node:test";
import assert from "node:assert/strict";
import { Fn, Point } from "../secp-compat.mjs";
import { rfc9591, verifyQuorum } from "./frost.mjs";

// RFC 9591 Appendix E.5, FROST(secp256k1, SHA-256), participants 1 and 3 of 3, threshold 2.
const V = {
  groupSecret: "0d004150d27c3bf2a42f312683d35fac7394b1e9e318249c1bfe7f0795a83114",
  groupPublic: "02f37c34b66ced1fb51c34a90bdae006901f10625cc06c4f64663b0eae87d87b4f",
  message: "74657374",
  coeff1: "fbf85eadae3058ea14f19148bb72b45e4399c0b16028acaf0395c9b03c823579",
  shares: {
    1: "08f89ffe80ac94dcb920c26f3f46140bfc7f95b493f8310f5fc1ea2b01f4254c",
    2: "04f0feac2edcedc6ce1253b7fab8c86b856a797f44d83d82a385554e6e401984",
    3: "00e95d59dd0d46b0e303e500b62b7ccb0e555d49f5b849f5e748c071da8c0dbc",
  },
  round1: {
    1: {
      hidingRand: "7ea5ed09af19f6ff21040c07ec2d2adbd35b759da5a401d4c99dd26b82391cb2",
      bindingRand: "47acab018f116020c10cb9b9abdc7ac10aae1b48ca6e36dc15acb6ec9be5cdc5",
      hiding: "841d3a6450d7580b4da83c8e618414d0f024391f2aeb511d7579224420aa81f0",
      binding: "8d2624f532af631377f33cf44b5ac5f849067cae2eacb88680a31e77c79b5a80",
      hidingCommit: "03c699af97d26bb4d3f05232ec5e1938c12f1e6ae97643c8f8f11c9820303f1904",
      bindingCommit: "02fa2aaccd51b948c9dc1a325d77226e98a5a3fe65fe9ba213761a60123040a45e",
      bindingFactor: "3e08fe561e075c653cbfd46908a10e7637c70c74f0a77d5fd45d1a750c739ec6",
      sigShare: "c4fce1775a1e141fb579944166eab0d65eefe7b98d480a569bbbfcb14f91c197",
    },
    3: {
      hidingRand: "e6cc56ccbd0502b3f6f831d91e2ebd01c4de0479e0191b66895a4ffd9b68d544",
      bindingRand: "7203d55eb82a5ca0d7d83674541ab55f6e76f1b85391d2c13706a89a064fd5b9",
      hiding: "2b19b13f193f4ce83a399362a90cdc1e0ddcd83e57089a7af0bdca71d47869b2",
      binding: "7a443bde83dc63ef52dda354005225ba0e553243402a4705ce28ffaafe0f5b98",
      hidingCommit: "03077507ba327fc074d2793955ef3410ee3f03b82b4cdc2370f71d865beb926ef6",
      bindingCommit: "02ad53031ddfbbacfc5fbda3d3b0c2445c8e3e99cbc4ca2db2aa283fa68525b135",
      bindingFactor: "93f79041bb3fd266105be251adaeb5fd7f8b104fb554a4ba9a0becea48ddbfd7",
      sigShare: "0160fd0d388932f4826d2ebcd6b9eaba734f7c71cf25b4279a4ca2581e47b18d",
    },
  },
  sig: "0205b6d04d3774c8929413e3c76024d54149c372d57aae62574ed74319b5ea14d0c65dde8492a7471437e6c2fe3da49b90d23f642b5c6dbe7e36089f096dd97324",
};

const hex = (/** @type {Uint8Array} */ bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
const unhex = (/** @type {string} */ text) => Uint8Array.from(text.match(/../g) ?? [], (h) => Number.parseInt(h, 16));
const scalar = (/** @type {string} */ text) => Fn.fromBytes(unhex(text));

test("RFC 9591 E.5: the local FROST(secp256k1, SHA-256) engine reproduces every vector", () => {
  const message = unhex(V.message);
  const secret = scalar(V.groupSecret);
  const a1 = scalar(V.coeff1);
  assert.equal(hex(Point.BASE.multiply(secret).toBytes()), V.groupPublic, "group public key");
  for (const i of [1, 2, 3]) {
    const share = Fn.add(secret, Fn.mul(a1, Fn.create(BigInt(i))));
    assert.equal(hex(Fn.toBytes(share)), V.shares[/** @type {1|2|3} */ (i)], `share ${i}`);
  }
  const pub = {
    signers: { min: 2, max: 3 },
    commitments: [Point.BASE.multiply(secret).toBytes(), Point.BASE.multiply(a1).toBytes()],
  };
  const signers = /** @type {const} */ ([1, 3]);
  const rows = signers.map((i) => {
    const r = V.round1[i];
    const signingShare = unhex(V.shares[i]);
    const hiding = rfc9591.nonceFromRandomness(unhex(r.hidingRand), signingShare);
    const binding = rfc9591.nonceFromRandomness(unhex(r.bindingRand), signingShare);
    assert.equal(hex(Fn.toBytes(hiding)), r.hiding, `P${i} hiding nonce`);
    assert.equal(hex(Fn.toBytes(binding)), r.binding, `P${i} binding nonce`);
    const commitments = { identifier: rfc9591.identifier(i), hiding: Point.BASE.multiply(hiding).toBytes(), binding: Point.BASE.multiply(binding).toBytes() };
    assert.equal(hex(commitments.hiding), r.hidingCommit, `P${i} hiding commitment`);
    assert.equal(hex(commitments.binding), r.bindingCommit, `P${i} binding commitment`);
    return { i, signingShare, nonces: { hiding: Fn.toBytes(hiding), binding: Fn.toBytes(binding) }, commitments };
  });
  const list = rows.map((row) => row.commitments);
  const factors = rfc9591.bindingFactors(pub.commitments[0], list, message);
  for (const row of rows) assert.equal(hex(Fn.toBytes(factors[row.commitments.identifier])), V.round1[/** @type {1|3} */ (row.i)].bindingFactor, `P${row.i} binding factor`);
  /** @type {Record<string, Uint8Array>} */
  const sigShares = {};
  for (const row of rows) {
    const share = rfc9591.engine.signShare({ identifier: row.commitments.identifier, signingShare: row.signingShare }, pub, row.nonces, list, message);
    assert.equal(hex(share), V.round1[/** @type {1|3} */ (row.i)].sigShare, `P${row.i} signature share`);
    sigShares[row.commitments.identifier] = share;
  }
  const sig = rfc9591.engine.aggregate(pub, list, message, sigShares);
  assert.equal(hex(sig), V.sig, "aggregate signature");
  assert.equal(rfc9591.engine.verify(unhex(V.sig), message, unhex(V.groupPublic)), true);
  assert.equal(rfc9591.engine.verify(unhex(V.sig), unhex("74657375"), unhex(V.groupPublic)), false, "another message fails");
  const flipped = unhex(V.sig);
  flipped[40] ^= 1;
  assert.equal(rfc9591.engine.verify(flipped, message, unhex(V.groupPublic)), false, "a flipped bit fails");
});

test("RFC 9591 E.5 signature through the app's verifyQuorum, and noble 2.x when installed", () => {
  const b64 = (/** @type {Uint8Array} */ u) => btoa(String.fromCharCode(...u));
  const proof = { algorithm: "FROST-secp256k1-SHA256-v1", deal: "TRUSTED_DEALER_NOT_DKG", postQuantum: false, message: "test", groupPublicKey: b64(unhex(V.groupPublic)), signature: b64(unhex(V.sig)) };
  assert.equal(verifyQuorum(proof, "test"), true);
  assert.equal(verifyQuorum({ ...proof, message: "tesu" }, "tesu"), false);
  const noble = rfc9591.nobleFrost();
  if (noble?.verify) assert.equal(noble.verify(unhex(V.sig), unhex(V.message), unhex(V.groupPublic)), true);
});
