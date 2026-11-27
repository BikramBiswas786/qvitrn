import assert from "node:assert/strict";
import test from "node:test";
import { ml_kem768 } from "@noble/post-quantum/ml-kem.js";
import { generateDeskKeys } from "./dataset-seal.mjs";
import { buildQzip, desktopPassword, fileNameFromReading, openingKeyCsv, openingKeyFile, openQuantumZip, originalFile, readOpeningCsv, readOpeningKey, readStoredZip, verifyAttachedPq } from "./qzip.mjs";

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
    password: desktopPassword(keys.secretKey),
  });
}

test("a quantum zip is a real zip and opens only with its key", () => {
  const keys = ml_kem768.keygen();
  const first = packed(keys);
  const second = packed(keys);
  assert.equal(first.bytes[0], 0x50);
  assert.equal(first.bytes[1], 0x4b);
  assert.equal(new TextDecoder().decode(first.bytes).includes("SECRET-SENTENCE-991"), false);
  const opened = openQuantumZip(first.bytes, keys.secretKey);
  assert.equal(opened.name, "stamp-epoch.json");
  assert.equal(new TextDecoder().decode(opened.bytes).startsWith("SECRET-SENTENCE-991"), true);
  assert.equal(verifyAttachedPq(opened.bytes), true);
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
  assert.match(csv, /desktop-password/);
  assert.equal(csv.includes("SECRET-SENTENCE-991"), false);
});

test("the key restores the original file bytes", () => {
  const keys = ml_kem768.keygen();
  const payload = btoa("hello-file");
  const reading = `qv-owner-doc@1\nname: stamp-epoch.json\nbytes: 10\nsha384: ab\nsensitive: none\n\nbinary: yes\npayload-b64: ${payload}`;
  const file = originalFile(reading);
  const built = buildQzip({ fileName: file.name, objectId, deskId: "desk_test", plainBytes: file.bytes, publicKey: keys.publicKey, password: desktopPassword(keys.secretKey) });
  const opened = openQuantumZip(built.bytes, keys.secretKey);
  assert.equal(opened.name, "stamp-epoch.json");
  assert.equal(new TextDecoder().decode(opened.bytes).startsWith("hello-file"), true);
  assert.equal(verifyAttachedPq(opened.bytes), true);
  assert.equal(new TextDecoder().decode(built.bytes).includes("hello-file"), false);
});

test("one NFT produces two different files and view needs the key", () => {
  const keys = ml_kem768.keygen();
  const reading = "qv-owner-doc@1\nname: stamp-epoch.json\nbytes: 10\nsha384: ab\nsensitive: none\n\nbinary: yes\npayload-b64: " + btoa("{\"epoch\":1}");
  const file = originalFile(reading);
  const built = buildQzip({ fileName: file.name, objectId, deskId: "desk_test", plainBytes: file.bytes, publicKey: keys.publicKey, password: desktopPassword(keys.secretKey) });
  const csv = openingKeyCsv({ fileName: built.fileName, zipHash: built.hash, deskId: "desk_test", kemSk: Buffer.from(keys.secretKey).toString("hex") });
  assert.notEqual(new TextDecoder().decode(built.bytes).slice(0, 4), csv.slice(0, 4));
  assert.equal(built.bytes[0], 0x50);
  assert.match(csv, /^field,value/);
  assert.equal(csv.includes("{\"epoch\":1}"), false);
  assert.throws(() => openQuantumZip(built.bytes, ml_kem768.keygen().secretKey));
  const viewed = openQuantumZip(built.bytes, keys.secretKey);
  assert.equal(viewed.name, "stamp-epoch.json");
  assert.equal(new TextDecoder().decode(viewed.bytes).startsWith("{\"epoch\":1}"), true);
  assert.equal(verifyAttachedPq(viewed.bytes), true);
  assert.equal(readOpeningCsv(csv).kemSk, Buffer.from(keys.secretKey).toString("hex"));
});

test("the desktop zip is one readable file with the seal at the bottom", () => {
  const keys = ml_kem768.keygen();
  const plain = new TextEncoder().encode("# Report\n\nReadable line.\n");
  const built = buildQzip({ fileName: "Q-VITRN-Midnight-Progress-2026-11-19.md", objectId, deskId: "desk_test", plainBytes: plain, publicKey: keys.publicKey, password: desktopPassword(keys.secretKey) });
  const entries = readStoredZip(built.bytes, desktopPassword(keys.secretKey));
  assert.deepEqual([...entries.keys()], ["Q-VITRN-Midnight-Progress-2026-11-19.md"]);
  const file = entries.get("Q-VITRN-Midnight-Progress-2026-11-19.md");
  const text = new TextDecoder().decode(file);
  assert.equal(text.startsWith("# Report\n\nReadable line.\n"), true);
  assert.equal(text.includes("qv-pq-seal@1"), true);
  assert.equal(text.includes("ML-DSA-65"), true);
  assert.equal(verifyAttachedPq(file), true);
  const changed = new Uint8Array(file);
  changed[0] = 0x58;
  assert.equal(verifyAttachedPq(changed), false);
  assert.equal(new TextDecoder().decode(built.bytes).includes("Readable line"), false);
});


