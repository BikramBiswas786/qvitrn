import assert from "node:assert/strict";
import test from "node:test";
import { sha384 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { ml_kem768 } from "@noble/post-quantum/ml-kem.js";
import { ciphertextSha384, generateDeskKeys, holdMessage, openSeal, openWithShared, ownerReport, pqStatement, rewrapSeal, sealTo, sharedSecretHex, signDesk, signPqWrap, verifyDesk, verifyPqWrap } from "./dataset-seal.mjs";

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

test("the owner report hides the document and the package has no plaintext", () => {
  const keys = ml_kem768.keygen();
  const objectId = "d".repeat(32);
  const body = "qv-owner-doc@1\nname: stamp-epoch.json\nbytes: 4\nsha384: ab\nsensitive: none\n\nSECRET-SENTENCE-991";
  const seal = sealTo(body, keys.publicKey, objectId);
  const report = ownerReport(openSeal(seal, keys.secretKey, objectId));
  assert.equal(report.includes("SECRET-SENTENCE-991"), false);
  assert.match(report, /not shown/);
  assert.equal(JSON.stringify(seal).includes("SECRET-SENTENCE-991"), false);
});

test("a dispute key opens the delivery, and the wrong key does not", () => {
  const objectId = "b".repeat(32);
  const buyer = ml_kem768.keygen();
  const reading = "listed-bytes";
  const seal = sealTo(reading, buyer.publicKey, objectId);
  const shared = sharedSecretHex(seal, buyer.secretKey);
  assert.equal(new TextDecoder().decode(openWithShared(seal, shared, objectId)), reading);
  assert.throws(() => openWithShared(seal, "00".repeat(32), objectId));
});

test("a mint wrap is signed by two PQ families and hides the document", () => {
  const desk = generateDeskKeys();
  const file = ml_kem768.keygen();
  const objectId = "e".repeat(32);
  const reading = "SECRET-REPORT-77";
  const seal = sealTo(reading, file.publicKey, objectId);
  const payTx = "ab".repeat(32);
  const wrap = signPqWrap({
    objectId,
    owner: "mn_addr_preview1example",
    plaintextSha384: seal.plaintextSha384,
    ciphertextSha384: ciphertextSha384(seal),
    kemPkSha384: bytesToHex(sha384(file.publicKey)),
    payTx,
  }, desk.dsaSk);
  assert.equal(verifyPqWrap(wrap, desk.dsaPk), true);
  assert.equal(wrap.statement.includes(payTx), true);
  assert.equal(JSON.stringify(wrap).includes(reading), false);
  assert.equal(JSON.stringify(wrap).includes(bytesToHex(file.secretKey)), false);
  assert.equal(openSeal(seal, file.secretKey, objectId), reading);
  assert.throws(() => openSeal(seal, desk.kemSk ? ml_kem768.keygen().secretKey : file.secretKey, objectId));
  const broken = { ...wrap, statement: wrap.statement.replace(payTx, "cd".repeat(32)) };
  assert.equal(verifyPqWrap(broken, desk.dsaPk), false);
  assert.equal(pqStatement({ objectId, owner: "mn_addr_preview1example", plaintextSha384: seal.plaintextSha384, ciphertextSha384: wrap.ciphertextSha384, kemPkSha384: wrap.kemPkSha384, payTx }), wrap.statement);
});

test("a hold signature names the owner and the payment", () => {
  const desk = generateDeskKeys();
  const message = holdMessage("c".repeat(32), "mn_addr_preview1example", desk.deskId, "ab".repeat(48), "cd".repeat(32));
  const sig = signDesk(message, desk.dsaSk);
  assert.equal(verifyDesk(message, sig, desk.dsaPk), true);
  assert.equal(verifyDesk(message + "\nextra", sig, desk.dsaPk), false);
});
