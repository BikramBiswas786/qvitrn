import assert from "node:assert/strict";
import test from "node:test";
import { ml_kem768 } from "@noble/post-quantum/ml-kem.js";
import { openSeal, sealTo } from "./dataset-seal.mjs";
import { buildQzip, fileNameFromReading, openingKeyCsv, openingKeyFile, readOpeningCsv, readOpeningKey, readQzip } from "./qzip.mjs";
import { generateDeskKeys } from "./dataset-seal.mjs";

const objectId = "e".repeat(32);

function packed(keys) {
  const reading = "qv-owner-doc@1\nname: stamp-epoch.json\nbytes: 20\nsha384: ab\nsensitive: none\n\nSECRET-SENTENCE-991";
  const wrap = sealTo(reading, keys.publicKey, objectId);
  return buildQzip({ fileName: fileNameFromReading(reading), objectId, deskId: "desk_test", wrap });
}

test("a post-quantum zip names the file, hides the document, and changes hash on each seal", () => {
  const keys = ml_kem768.keygen();
  const first = packed(keys);
  const second = packed(keys);
  const opened = readQzip(first.bytes);
  assert.equal(opened.fileName, "stamp-epoch.json");
  assert.match(opened.heading, /^Q-VITRN post-quantum zip/);
  assert.equal(opened.heading.includes("SECRET-SENTENCE-991"), false);
  assert.equal(new TextDecoder().decode(first.bytes).includes("SECRET-SENTENCE-991"), false);
  assert.equal(openSeal(opened.wrap, keys.secretKey, objectId).includes("SECRET-SENTENCE-991"), true);
  assert.throws(() => openSeal(opened.wrap, ml_kem768.keygen().secretKey, objectId));
  assert.notEqual(first.hash, second.hash);
  assert.equal(first.hash.length, 96);
});

test("the opening key is not inside the zip", () => {
  const desk = generateDeskKeys();
  const keys = ml_kem768.keygen();
  const built = packed(keys);
  const key = openingKeyFile({ deskId: desk.deskId, kemSk: desk.kemSk });
  assert.equal(readOpeningKey(JSON.stringify(key)).kemSk, desk.kemSk);
  assert.equal(new TextDecoder().decode(built.bytes).includes(desk.kemSk), false);
  assert.throws(() => readOpeningKey("{\"schema\":\"qv-qzip-key@1\",\"kemSk\":\"abcd\"}"));
});

test("the key CSV is separate from the black-box zip", () => {
  const desk = generateDeskKeys();
  const keys = ml_kem768.keygen();
  const built = packed(keys);
  const csv = openingKeyCsv({ fileName: built.fileName, zipHash: built.hash, deskId: desk.deskId, kemSk: desk.kemSk });
  assert.equal(readOpeningCsv(csv).kemSk, desk.kemSk);
  assert.match(csv, /Write the opening key on paper/);
  assert.equal(new TextDecoder().decode(built.bytes).includes(desk.kemSk), false);
  assert.equal(csv.includes("SECRET-SENTENCE-991"), false);
});
