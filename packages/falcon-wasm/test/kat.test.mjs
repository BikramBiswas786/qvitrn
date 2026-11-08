import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { loadFalcon, FALCON_512, FALCON_1024 } from "../src/index.js";
import { parseRsp } from "./parse-rsp.mjs";

const root = dirname(fileURLToPath(import.meta.url));

function toHex(u8) {
  return Buffer.from(u8).toString("hex").toUpperCase();
}

async function runKat(level, rspName, sizes) {
  const falcon = await loadFalcon();
  const rsp = parseRsp(readFileSync(join(root, "kats", rspName), "utf8"));
  assert.equal(rsp.seed.length, 48);
  assert.equal(rsp.pk.length, sizes.publicKeyBytes);
  assert.equal(rsp.sk.length, sizes.secretKeyBytes);
  assert.equal(rsp.msg.length, rsp.mlen);

  // Detached signature is first CRYPTO_BYTES of sm; message follows.
  const sigFromSm = rsp.sm.slice(0, sizes.signatureBytes);
  const msgFromSm = rsp.sm.slice(sizes.signatureBytes);
  assert.equal(msgFromSm.length, rsp.mlen);
  assert.deepEqual(msgFromSm, rsp.msg);
  assert.equal(rsp.smlen, sizes.signatureBytes + rsp.mlen);

  // Replay KAT: init entropy 0..47, consume first 48-byte seed via randombytes,
  // then re-init with that seed (matches PQClean nistkat.c).
  const entropy = new Uint8Array(48);
  for (let i = 0; i < 48; i++) entropy[i] = i;
  falcon.nistKatInit(entropy);
  // First randombytes(48) produces the seed field
  // We don't expose raw randombytes; instead re-init with rsp.seed like nistkat does
  falcon.nistKatInit(rsp.seed);

  const keys = falcon.keygen(level);
  assert.equal(toHex(keys.publicKey), toHex(rsp.pk), "pk must match KAT");
  assert.equal(toHex(keys.secretKey), toHex(rsp.sk), "sk must match KAT");

  const sig = falcon.sign(keys.secretKey, rsp.msg, level);
  assert.equal(sig.length, sizes.signatureBytes);
  assert.equal(toHex(sig), toHex(sigFromSm), "signature must match KAT sm prefix");

  assert.equal(falcon.verify(keys.publicKey, rsp.msg, sig, level), true);
  assert.equal(falcon.verify(rsp.pk, rsp.msg, sigFromSm, level), true);

  // Tamper message
  const badMsg = new Uint8Array(rsp.msg);
  badMsg[0] ^= 0x01;
  assert.equal(falcon.verify(rsp.pk, badMsg, sigFromSm, level), false);

  // Tamper signature (flip a byte in the body, not only padding)
  const badSig = new Uint8Array(sigFromSm);
  badSig[50] ^= 0x01;
  assert.equal(falcon.verify(rsp.pk, rsp.msg, badSig, level), false);

  falcon.useSystemRng();
}

describe("Falcon-padded KAT", () => {
  it("Falcon-padded-512 matches PQClean NIST KAT (META sha256 verified upstream)", async () => {
    await runKat(512, "falcon-padded-512.rsp", FALCON_512);
  });
  it("Falcon-padded-1024 matches PQClean NIST KAT", async () => {
    await runKat(1024, "falcon-padded-1024.rsp", FALCON_1024);
  });
});
