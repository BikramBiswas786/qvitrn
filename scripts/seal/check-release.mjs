/**
 * Recompute every published tool hash and recover the operator signature.
 * No private key.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { secp256k1 } from "@noble/curves/secp256k1.js";
import { keccak_256 } from "@noble/hashes/sha3.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "../../public/tools");
const EVM = "0x620b69e63699edf397146d1306e38fc9f289f981";

function recover(message, signatureHex) {
  const raw = signatureHex.replace(/^0x/, "");
  const bytes = new Uint8Array(raw.length / 2);
  for (let i = 0; i < bytes.length; i += 1) bytes[i] = Number.parseInt(raw.slice(i * 2, i * 2 + 2), 16);
  let bit = bytes[64];
  if (bit >= 27) bit -= 27;
  const body = new TextEncoder().encode(message);
  const prefix = new TextEncoder().encode(`\u0019Ethereum Signed Message:\n${body.length}`);
  const hashed = keccak_256(new Uint8Array([...prefix, ...body]));
  const sig = secp256k1.Signature.fromCompact(bytes.slice(0, 64)).addRecoveryBit(bit);
  const pub = sig.recoverPublicKey(hashed).toRawBytes(false);
  const addr = keccak_256(pub.slice(1)).slice(-20);
  return `0x${Array.from(addr, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

function signatureOf(text) {
  const line = text.split("\n").find((row) => row.startsWith("signature: "));
  return line ? line.slice("signature: ".length).trim() : "";
}

test("operator signatures match the published tools", () => {
  const release = JSON.parse(readFileSync(join(root, "RELEASE.json"), "utf8"));
  assert.equal(release.account, "0.0.10015230");
  assert.match(release.not, /Not an independent audit|not an independent audit/);
  assert.match(release.not, /404/);
  let signed = 0;
  for (const file of release.files) {
    const hash = createHash("sha384").update(readFileSync(join(root, file.path))).digest("hex");
    assert.equal(file.sha384, hash);
    const checksumName = file.path.replace(/\.mjs$/, ".sha384");
    assert.equal(readFileSync(join(root, checksumName), "utf8"), `${hash}  ${file.path}\n`);
    if (!file.sig) continue;
    const sig = signatureOf(readFileSync(join(root, file.sig), "utf8"));
    assert.equal(recover(readFileSync(join(root, checksumName), "utf8"), sig).toLowerCase(), EVM);
    signed += 1;
  }
  assert.ok(signed >= 2);
});
