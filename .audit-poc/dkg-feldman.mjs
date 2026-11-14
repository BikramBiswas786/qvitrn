// A dealer (contribution 2) sends guardian 1 a garbage byte share but a valid Feldman scalar. dkgJoint accepts it.
import { readFileSync, writeFileSync } from "node:fs";
const src = readFileSync("../src/lib/continuity/dkg.mjs","utf8").replace('"../secp-compat.mjs"','"../src/lib/secp-compat.mjs"');
writeFileSync("./_dkg.mjs", src);
const D = await import("./_dkg.mjs");
import { ml_kem768 } from "@noble/post-quantum/ml-kem.js";
import { gcm } from "@noble/ciphers/aes.js";
import { sha384 } from "@noble/hashes/sha2.js";
import { bytesToHex, randomBytes } from "@noble/hashes/utils.js";
const unb64 = (t) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0)); const b64 = (u) => btoa(String.fromCharCode(...u));
const holders = [1,2,3].map((index) => ({ index, ...ml_kem768.keygen() }));
const cards = holders.map((h) => ({ index: h.index, publicKey: h.publicKey }));
const made = holders.map((h) => D.dkgContribute(h.index, cards));
// malicious contribution 2 rewrites its box to guardian 1: keep Feldman scalar (bytes 32..64), replace byte share (0..32)
const evil = structuredClone(made[1].contribution);
const box = evil.boxes.find((b) => b.to === 1);
const shared = ml_kem768.decapsulate(unb64(box.kem), holders[0].secretKey); // stand-in: dealer knows what it encrypted; re-encapsulate fresh instead
const body = gcm(shared, unb64(box.nonce)).decrypt(unb64(box.cipher)).subarray(0, 64);
const forged = new Uint8Array(64); forged.set(randomBytes(32), 0); forged.set(body.subarray(32), 32);
const digest = sha384(forged); const wrapped = new Uint8Array(112); wrapped.set(forged, 0); wrapped.set(digest, 64);
const enc = ml_kem768.encapsulate(holders[0].publicKey); const nonce = randomBytes(12);
Object.assign(box, { kem: b64(enc.cipherText), nonce: b64(nonce), cipher: b64(gcm(enc.sharedSecret, nonce).encrypt(wrapped)), shareHash: bytesToHex(digest) });
const contribs = [made[0].contribution, evil, made[2].contribution];
const joints = holders.map((h, i) => D.dkgJoint(made[i].local, contribs, h.secretKey));
console.log("all three guardians' Feldman checks passed:", joints.map((j) => j.ok));
const drafted = await D.dkgBody("secret dkg note!!", joints, contribs);
const pack = D.finishDkg(drafted.body, D.signDkgMl(drafted.body, made[0].local), D.signDkgSlh(drafted.body, made[1].local)).pack;
const o12 = await D.dkgOpen(pack, [joints[0], joints[1]]);
const o23 = await D.dkgOpen(pack, [joints[1], joints[2]]);
const o13 = await D.dkgOpen(pack, [joints[0], joints[2]]);
console.log("open 1+2:", o12.ok, "| open 2+3:", o23.ok, o23.detail, "| open 1+3:", o13.ok, o13.detail);
