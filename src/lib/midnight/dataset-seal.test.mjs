import assert from "node:assert/strict";
import test from "node:test";
import { ml_kem768 } from "@noble/post-quantum/ml-kem.js";
import { openSeal, rewrapSeal, sealTo, holdMessage, signDesk, verifyDesk, generateDeskKeys } from "./dataset-seal.mjs";

test("a new wrap opens for the buyer and the previous key fails", () => {
  const objectId = "a".repeat(32);
  const issuer = ml_kem768.keygen();
  const buyer = ml_kem768.keygen();
  const reading = "Harbor gauge\nsample: 19c4\nnot for an agent";
  const escrow = sealTo(reading, issuer.publicKey, objectId);
  assert.equal(openSeal(escrow, issuer.secretKey, objectId), reading);
  const handed = rewrapSeal(escrow, issuer.secretKey, buyer.publicKey, objectId);
  assert.equal(openSeal(handed, buyer.secretKey, objectId), reading);
  assert.notEqual(handed.kemCiphertextHex, escrow.kemCiphertextHex);
  assert.throws(() => openSeal(handed, issuer.secretKey, objectId));
});

test("the public seal has no reading", () => {
  const keys = ml_kem768.keygen();
  const seal = sealTo("secret reading", keys.publicKey, "b".repeat(32));
  const packed = JSON.stringify(seal);
  assert.equal(packed.includes("secret reading"), false);
  assert.ok(seal.plaintextSha384.length === 96);
});

test("a hold signature names the owner and the payment", () => {
  const desk = generateDeskKeys();
  const message = holdMessage("c".repeat(32), "mn_addr_preview1example", desk.deskId, "ab".repeat(48), "cd".repeat(32));
  const sig = signDesk(message, desk.dsaSk);
  assert.equal(verifyDesk(message, sig, desk.dsaPk), true);
  assert.equal(verifyDesk(message + "\nextra", sig, desk.dsaPk), false);
});
