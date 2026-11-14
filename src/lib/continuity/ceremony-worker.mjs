/**
 * One guardian process for qv-ceremony@2.
 * Arguments: command, shared directory, private directory, index.
 * Public files go to the shared directory. Keys and joint shares stay in this process's private directory.
 * A joint share leaves its process only sealed (ML-KEM-768 + AES-256-GCM) to one named card.
 * It does not open a socket.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gcm } from "@noble/ciphers/aes.js";
import { randomBytes } from "@noble/hashes/utils.js";
import { ml_kem768 } from "@noble/post-quantum/ml-kem.js";
import { Fn } from "../secp-compat.mjs";
import { dkgBody, dkgContribute, dkgJoint, dkgOpen, pinKeyDeal, signDkgMl, signDkgSlh } from "./dkg.mjs";

const [command, shared, own, indexText, toText] = process.argv.slice(2);
const index = Number(indexText);
const te = new TextEncoder();
const td = new TextDecoder();

/** @param {Uint8Array | number[]} bytes */
function b64(bytes) {
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text);
}

/** @param {string} value */
function unb64(value) {
  const text = atob(value);
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i += 1) out[i] = text.charCodeAt(i);
  return out;
}

/** @param {any} [result] */
function finish(result) {
  writeFileSync(join(shared, `result-${command}-${index || 0}.json`), JSON.stringify({ ok: result.ok, detail: result.detail || "", pid: process.pid }));
  writeFileSync(join(shared, `pid-${command}-${index || 0}.txt`), String(process.pid));
  process.exit(result.ok ? 0 : 1);
}

const readShared = /** @param {any} [name] */ (name) => JSON.parse(readFileSync(join(shared, name), "utf8"));
const readOwn = /** @param {any} [name] */ (name) => JSON.parse(readFileSync(join(own, name), "utf8"));

/** @param {any} [raw] */
function jointOf(raw) {
  return { index: raw.index, jointShare: unb64(raw.jointShare), jointBlind: Fn.fromBytes(unb64(raw.jointBlind)), shareHash: raw.shareHash };
}

/** @param {any} [from] */
function openHandoff(from) {
  const box = readShared(`handoff-${from}-to-${index}.json`);
  const device = readOwn(`device-${index}.json`);
  const key = ml_kem768.decapsulate(unb64(box.kem), unb64(device.kemSk));
  const aad = te.encode(`qv-ceremony@2|handoff|${from}|${index}`);
  return jointOf(JSON.parse(td.decode(gcm(key, unb64(box.nonce), aad).decrypt(unb64(box.cipher)))));
}

try {
  if (!shared || !own || !command) finish({ ok: false, detail: "worker arguments missing" });
  if (command === "card") {
    const keys = ml_kem768.keygen();
    writeFileSync(join(shared, `card-${index}.json`), JSON.stringify({ index, publicKeyB64: b64(keys.publicKey) }));
    writeFileSync(join(own, `device-${index}.json`), JSON.stringify({ index, kemSk: b64(keys.secretKey) }));
    finish({ ok: true, detail: "card written" });
  }
  if (command === "contribute") {
    const cards = [1, 2, 3].map((item) => {
      const card = readShared(`card-${item}.json`);
      return { index: card.index, publicKey: unb64(card.publicKeyB64) };
    });
    const made = dkgContribute(index, cards);
    if (!made.ok) finish(made);
    writeFileSync(join(shared, `contrib-${index}.json`), JSON.stringify(made.contribution));
    const device = readOwn(`device-${index}.json`);
    if (made.local.dsaSk) device.dsaSk = b64(made.local.dsaSk);
    if (made.local.slhSk) device.slhSk = b64(made.local.slhSk);
    writeFileSync(join(own, `device-${index}.json`), JSON.stringify(device));
    finish({ ok: true, detail: "contribution written" });
  }
  if (command === "pin") {
    // The opener pins contribution 1's ML-DSA key and contribution 2's SLH-DSA key in its own trust root, kept in its own directory.
    const pinned = pinKeyDeal([1, 2, 3].map((item) => readShared(`contrib-${item}.json`)));
    if (!pinned.ok) finish(pinned);
    writeFileSync(join(own, "trust.json"), JSON.stringify(pinned.trust));
    finish({ ok: true, detail: "key-deal signers pinned in the opener's trust root" });
  }
  if (command === "joint") {
    const device = readOwn(`device-${index}.json`);
    const contributions = [1, 2, 3].map((item) => readShared(`contrib-${item}.json`));
    const joint = dkgJoint({ index }, contributions, unb64(device.kemSk));
    if (!joint.ok) finish(joint);
    writeFileSync(join(own, `joint-${index}.json`), JSON.stringify({ index: joint.index, jointShare: b64(joint.jointShare), jointBlind: b64(Fn.toBytes(joint.jointBlind)), shareHash: joint.shareHash }));
    writeFileSync(join(shared, `hash-${index}.json`), JSON.stringify({ index: joint.index, shareHash: joint.shareHash }));
    finish({ ok: true, detail: "joint written to this process's own directory" });
  }
  if (command === "handoff") {
    const to = Number(toText);
    const raw = readFileSync(join(own, `joint-${index}.json`), "utf8");
    const card = readShared(`card-${to}.json`);
    const enc = ml_kem768.encapsulate(unb64(card.publicKeyB64));
    const nonce = randomBytes(12);
    const aad = te.encode(`qv-ceremony@2|handoff|${index}|${to}`);
    writeFileSync(join(shared, `handoff-${index}-to-${to}.json`), JSON.stringify({ from: index, to, kem: b64(enc.cipherText), nonce: b64(nonce), cipher: b64(gcm(enc.sharedSecret, nonce, aad).encrypt(te.encode(raw))) }));
    finish({ ok: true, detail: "joint share sealed to one card" });
  }
  if (command === "seal") {
    const plain = readOwn("plain.json").plaintext;
    const mine = jointOf(readOwn(`joint-${index}.json`));
    const theirs = openHandoff(Number(toText));
    const contributions = [1, 2, 3].map((item) => readShared(`contrib-${item}.json`));
    const hashes = [1, 2, 3].map((item) => readShared(`hash-${item}.json`));
    const body = await dkgBody(plain, [mine, theirs], contributions, hashes);
    if (!body.ok) finish(body);
    writeFileSync(join(shared, "body.json"), JSON.stringify(body.body));
    finish({ ok: true, detail: "sealed from two joint shares" });
  }
  if (command === "sign-ml") {
    const body = readShared("body.json");
    const device = readOwn(`device-${index}.json`);
    const signed = signDkgMl(body, { dsaSk: unb64(device.dsaSk) });
    if (!signed.ok) finish(signed);
    writeFileSync(join(shared, "sig-ml.json"), JSON.stringify(signed));
    finish({ ok: true, detail: "ml signed" });
  }
  if (command === "sign-slh") {
    const body = readShared("body.json");
    const device = readOwn(`device-${index}.json`);
    const signed = signDkgSlh(body, { slhSk: unb64(device.slhSk) });
    if (!signed.ok) finish(signed);
    writeFileSync(join(shared, "sig-slh.json"), JSON.stringify(signed));
    finish({ ok: true, detail: "slh signed" });
  }
  if (command === "open") {
    const pack = readShared("pack.json");
    const joints = [1, 2].map((from) => openHandoff(from));
    const opened = await dkgOpen(pack, joints, readOwn("trust.json"));
    writeFileSync(join(own, "opened.json"), JSON.stringify({ ok: opened.ok, plaintext: opened.plaintext || "", detail: opened.detail || "" }));
    finish(opened.ok ? { ok: true, detail: opened.detail } : opened);
  }
  finish({ ok: false, detail: "unknown worker command" });
} catch (error) {
  finish({ ok: false, detail: error instanceof Error ? error.message : "worker failed" });
}
