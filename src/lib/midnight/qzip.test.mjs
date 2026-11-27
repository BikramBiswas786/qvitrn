import assert from "node:assert/strict";
import test from "node:test";
import { ml_kem768 } from "@noble/post-quantum/ml-kem.js";
import { generateDeskKeys } from "./dataset-seal.mjs";
import { buildQzip, fileNameFromReading, openingKeyCsv, openingKeyFile, openQuantumZip, originalFile, readOpeningCsv, readOpeningKey } from "./qzip.mjs";

const objectId = "e".repeat(32);

function packed(keys) {
  const reading = "qv-owner-doc@1\nname: stamp-epoch.json\nbytes: 20\nsha384: ab\nsensitive: none\n\nSECRET-SENTENCE-991";
  const file = originalFile(reading);
  return buildQzip({
    fileName: fileNameFromReading(reading),
    objectId,
    deskId: "desk_test",
    plainBytes: file.bytes,
    publicKey: keys.publicKey,
  });
}

test("a quantum zip is not a normal zip and opens only with its key", () => {
  const keys = ml_kem768.keygen();
  const first = packed(keys);
  const second = packed(keys);
  assert.equal(first.bytes[0], 0x51);
  assert.notEqual(first.bytes[0], 0x50);
  assert.equal(new TextDecoder().decode(first.bytes.slice(0, 6)), "QVZIP1");
  assert.equal(new TextDecoder().decode(first.bytes).includes("SECRET-SENTENCE-991"), false);
  const opened = openQuantumZip(first.bytes, keys.secretKey);
  assert.equal(opened.name, "stamp-epoch.json");
  assert.equal(new TextDecoder().decode(opened.bytes), "SECRET-SENTENCE-991");
  assert.throws(() => openQuantumZip(first.bytes, ml_kem768.keygen().secretKey));
  assert.notEqual(first.hash, second.hash);
  assert.equal(first.hash.length, 96);
});

test("the opening key is not inside the quantum zip", () => {
  const desk = generateDeskKeys();
  const built = packed(ml_kem768.keygen());
  const key = openingKeyFile({ deskId: desk.deskId, kemSk: desk.kemSk });
  assert.equal(readOpeningKey(JSON.stringify(key)).kemSk, desk.kemSk);
  assert.equal(new TextDecoder().decode(built.bytes).includes(desk.kemSk), false);
  assert.throws(() => readOpeningKey("{\"schema\":\"qv-qzip-key@1\",\"kemSk\":\"abcd\"}"));
});

test("the key CSV is the second file and does not hold the document", () => {
  const desk = generateDeskKeys();
  const built = packed(ml_kem768.keygen());
  const csv = openingKeyCsv({ fileName: built.fileName, zipHash: built.hash, deskId: desk.deskId, kemSk: desk.kemSk });
  assert.equal(readOpeningCsv(csv).kemSk, desk.kemSk);
  assert.match(csv, /does not open as a normal zip/);
  assert.equal(csv.includes("SECRET-SENTENCE-991"), false);
});

test("the key restores the original file bytes", () => {
  const keys = ml_kem768.keygen();
  const payload = btoa("hello-file");
  const reading = `qv-owner-doc@1\nname: stamp-epoch.json\nbytes: 10\nsha384: ab\nsensitive: none\n\nbinary: yes\npayload-b64: ${payload}`;
  const file = originalFile(reading);
  const built = buildQzip({ fileName: file.name, objectId, deskId: "desk_test", plainBytes: file.bytes, publicKey: keys.publicKey });
  const opened = openQuantumZip(built.bytes, keys.secretKey);
  assert.equal(opened.name, "stamp-epoch.json");
  assert.equal(new TextDecoder().decode(opened.bytes), "hello-file");
  assert.equal(new TextDecoder().decode(built.bytes).includes("hello-file"), false);
});
