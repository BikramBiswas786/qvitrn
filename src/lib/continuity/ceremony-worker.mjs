// @ts-nocheck
/**
 * One guardian process for qv-ceremony@1.
 * It reads and writes files in the directory it is given. It does not open a socket.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ml_kem768 } from "@noble/post-quantum/ml-kem.js";
import { Fn } from "../secp-compat.mjs";
import { dkgContribute, dkgJoint, dkgOpen, signDkgMl, signDkgSlh } from "./dkg.mjs";

const [command, dir, indexText] = process.argv.slice(2);
const index = Number(indexText);

function b64(bytes) {
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text);
}

function unb64(value) {
  const text = atob(value);
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i += 1) out[i] = text.charCodeAt(i);
  return out;
}

function finish(result) {
  writeFileSync(join(dir, `result-${command}-${index || 0}.json`), JSON.stringify({ ...result, pid: process.pid }));
  writeFileSync(join(dir, `pid-${command}-${index || 0}.txt`), String(process.pid));
  process.exit(result.ok ? 0 : 1);
}

function readJson(name) {
  return JSON.parse(readFileSync(join(dir, name), "utf8"));
}

try {
  if (!dir || !command) finish({ ok: false, detail: "worker arguments missing" });
  if (command === "card") {
    const keys = ml_kem768.keygen();
    writeFileSync(join(dir, `card-${index}.json`), JSON.stringify({ index, publicKeyB64: b64(keys.publicKey) }));
    writeFileSync(join(dir, `device-${index}.json`), JSON.stringify({ index, kemSk: b64(keys.secretKey) }));
    finish({ ok: true, detail: "card written" });
  }
  if (command === "contribute") {
    const cards = [1, 2, 3].map((item) => {
      const card = readJson(`card-${item}.json`);
      return { index: card.index, publicKey: unb64(card.publicKeyB64) };
    });
    const made = dkgContribute(index, cards);
    if (!made.ok) finish(made);
    writeFileSync(join(dir, `contrib-${index}.json`), JSON.stringify(made.contribution));
    const device = readJson(`device-${index}.json`);
    if (made.local.dsaSk) device.dsaSk = b64(made.local.dsaSk);
    if (made.local.slhSk) device.slhSk = b64(made.local.slhSk);
    writeFileSync(join(dir, `device-${index}.json`), JSON.stringify(device));
    finish({ ok: true, detail: "contribution written" });
  }
  if (command === "joint") {
    const device = readJson(`device-${index}.json`);
    const contributions = [1, 2, 3].map((item) => readJson(`contrib-${item}.json`));
    const joint = dkgJoint({ index }, contributions, unb64(device.kemSk));
    if (!joint.ok) finish(joint);
    writeFileSync(
      join(dir, `joint-${index}.json`),
      JSON.stringify({
        index: joint.index,
        jointShare: b64(joint.jointShare),
        jointFeldman: b64(Fn.toBytes(joint.jointFeldman)),
        shareHash: joint.shareHash,
      }),
    );
    finish({ ok: true, detail: "joint written" });
  }
  if (command === "sign-ml") {
    const body = readJson("body.json");
    const device = readJson("device-1.json");
    const signed = signDkgMl(body, { dsaSk: unb64(device.dsaSk) });
    if (!signed.ok) finish(signed);
    writeFileSync(join(dir, "sig-ml.json"), JSON.stringify(signed));
    finish({ ok: true, detail: "ml signed" });
  }
  if (command === "sign-slh") {
    const body = readJson("body.json");
    const device = readJson("device-2.json");
    const signed = signDkgSlh(body, { slhSk: unb64(device.slhSk) });
    if (!signed.ok) finish(signed);
    writeFileSync(join(dir, "sig-slh.json"), JSON.stringify(signed));
    finish({ ok: true, detail: "slh signed" });
  }
  if (command === "open") {
    const pack = readJson("pack.json");
    const joints = [1, 2].map((item) => {
      const raw = readJson(`joint-${item}.json`);
      return { index: raw.index, jointShare: unb64(raw.jointShare), jointFeldman: Fn.fromBytes(unb64(raw.jointFeldman)), shareHash: raw.shareHash };
    });
    const opened = await dkgOpen(pack, joints);
    writeFileSync(join(dir, "opened.json"), JSON.stringify({ ok: opened.ok, plaintext: opened.plaintext || "", detail: opened.detail || "" }));
    finish(opened.ok ? { ok: true, detail: opened.detail } : opened);
  }
  finish({ ok: false, detail: "unknown worker command" });
} catch (error) {
  finish({ ok: false, detail: error instanceof Error ? error.message : "worker failed" });
}
