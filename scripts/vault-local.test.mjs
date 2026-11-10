import assert from "node:assert/strict";
import test from "node:test";
import { generateVaultKeys, openVault, sealVault, verifyVaultPack } from "../src/lib/qvitrn/vault-core.mjs";

test("a vault package holds the file and only the right secrets open it", async () => {
  const keys = generateVaultKeys();
  const other = generateVaultKeys();
  const text = new TextEncoder().encode("Clause 1. This sentence is the file, not a hash of a file left on the laptop.");
  const pack = await sealVault({
    name: "clause.txt",
    mime: "text/plain",
    bytes: text,
    recipientPublicKey: keys.kemPublicKey,
    signerPublicKey: keys.dsaPublicKey,
    signerSecretKey: keys.dsaSecretKey,
  });
  assert.equal(verifyVaultPack(pack).ok, true);
  const opened = await openVault(pack, keys.kemSecretKey);
  assert.equal(opened.ok, true);
  assert.deepEqual(opened.bytes, text);
  const wrong = await openVault(pack, other.kemSecretKey);
  assert.equal(wrong.ok, false);
  const hybrid = await sealVault({
    name: "clause.txt",
    mime: "text/plain",
    bytes: text,
    recipientPublicKey: keys.kemPublicKey,
    signerPublicKey: keys.dsaPublicKey,
    signerSecretKey: keys.dsaSecretKey,
    xPublicKey: keys.xPublicKey,
    slhPublicKey: keys.slhPublicKey,
    slhSecretKey: keys.slhSecretKey,
  });
  assert.equal(hybrid.v, "q-vitrn/vault@2");
  assert.equal(verifyVaultPack(hybrid).ok, true);
  const openedHybrid = await openVault(hybrid, keys);
  assert.equal(openedHybrid.ok, true);
  assert.deepEqual(openedHybrid.bytes, text);
  const kemOnly = await openVault(hybrid, keys.kemSecretKey);
  assert.equal(kemOnly.ok, false);
  const wrongHybrid = await openVault(hybrid, other);
  assert.equal(wrongHybrid.ok, false);
  const tampered = { ...hybrid, ciphertext: `${hybrid.ciphertext.slice(0, -4)}AAAA` };
  assert.equal(verifyVaultPack(tampered).ok, false);
  const swapped = { ...pack, name: "other.txt" };
  assert.equal(verifyVaultPack(swapped).ok, false);
});

test("a few megabytes seal and open, and the cap refuses more", async () => {
  const keys = generateVaultKeys();
  const big = new Uint8Array(3 * 1024 * 1024);
  big[0] = 1;
  big[big.length - 1] = 2;
  const pack = await sealVault({
    name: "three-mb.bin",
    mime: "application/octet-stream",
    bytes: big,
    recipientPublicKey: keys.kemPublicKey,
    signerPublicKey: keys.dsaPublicKey,
    signerSecretKey: keys.dsaSecretKey,
    xPublicKey: keys.xPublicKey,
    slhPublicKey: keys.slhPublicKey,
    slhSecretKey: keys.slhSecretKey,
  });
  const opened = await openVault(pack, keys);
  assert.equal(opened.ok, true);
  assert.equal(opened.bytes.length, big.length);
  assert.equal(opened.bytes[0], 1);
  assert.equal(opened.bytes[big.length - 1], 2);
  await assert.rejects(
    sealVault({
      name: "too-big.bin",
      mime: "application/octet-stream",
      bytes: new Uint8Array(8 * 1024 * 1024 + 1),
      recipientPublicKey: keys.kemPublicKey,
      signerPublicKey: keys.dsaPublicKey,
      signerSecretKey: keys.dsaSecretKey,
    }),
    /cap/,
  );
});
