import assert from "node:assert/strict";
import test from "node:test";
import { generateVaultKeys, openVault, sealVault, verifyVaultPack } from "../src/lib/qvitrn/vault-core.mjs";

test("a vault package holds the file and only the ML-KEM secret opens it", async () => {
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
  const tampered = { ...pack, ciphertext: `${pack.ciphertext.slice(0, -4)}AAAA` };
  assert.equal(verifyVaultPack(tampered).ok, false);
  const swapped = { ...pack, name: "other.txt" };
  assert.equal(verifyVaultPack(swapped).ok, false);
});
