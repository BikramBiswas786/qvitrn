import assert from "node:assert/strict";
import test from "node:test";
import { fingerprintManifest, generateVaultKeys, openVault, sealVault, vaultMode, VAULT_FINGERPRINT_MAX, VAULT_MAX_PLAIN } from "../src/lib/qvitrn/vault-core.mjs";

function synthetic(size) {
  const bytes = new Uint8Array(size);
  bytes[0] = 7;
  bytes[size - 1] = 9;
  return bytes;
}

test("size boundaries decide encrypted, fingerprint, or nothing", () => {
  assert.equal(vaultMode(VAULT_MAX_PLAIN - 1), "encrypted");
  assert.equal(vaultMode(VAULT_MAX_PLAIN), "encrypted");
  assert.equal(vaultMode(VAULT_MAX_PLAIN + 1), "fingerprint");
  assert.equal(vaultMode(VAULT_FINGERPRINT_MAX), "fingerprint");
  assert.equal(vaultMode(VAULT_FINGERPRINT_MAX + 1), "too-large");
});

test("an 8 MB package opens; a fingerprint does not restore the file", async () => {
  const keys = generateVaultKeys();
  const edge = synthetic(VAULT_MAX_PLAIN);
  const pack = await sealVault({
    name: "edge.bin",
    mime: "application/octet-stream",
    bytes: edge,
    recipientPublicKey: keys.kemPublicKey,
    signerPublicKey: keys.dsaPublicKey,
    signerSecretKey: keys.dsaSecretKey,
    xPublicKey: keys.xPublicKey,
    slhPublicKey: keys.slhPublicKey,
    slhSecretKey: keys.slhSecretKey,
  });
  const opened = await openVault(pack, keys);
  assert.equal(opened.ok, true);
  assert.equal(opened.bytes.length, edge.length);
  assert.equal(opened.bytes[0], 7);
  assert.equal(opened.bytes[edge.length - 1], 9);

  const large = synthetic(VAULT_MAX_PLAIN + 1);
  const manifest = fingerprintManifest("large.bin", "application/octet-stream", large);
  const parsed = JSON.parse(manifest);
  assert.equal(parsed.plainBytes, large.length);
  assert.equal(manifest.includes(Buffer.from(large).toString("base64")), false);
  const sealed = await sealVault({
    name: "large.bin.manifest",
    mime: "application/json",
    bytes: new TextEncoder().encode(manifest),
    recipientPublicKey: keys.kemPublicKey,
    signerPublicKey: keys.dsaPublicKey,
    signerSecretKey: keys.dsaSecretKey,
    xPublicKey: keys.xPublicKey,
    slhPublicKey: keys.slhPublicKey,
    slhSecretKey: keys.slhSecretKey,
  });
  const fromManifest = await openVault(sealed, keys);
  assert.equal(fromManifest.ok, true);
  assert.notEqual(fromManifest.bytes.length, large.length);
  const text = new TextDecoder().decode(fromManifest.bytes);
  assert.equal(text.includes("Fingerprint only"), true);
  assert.equal(text.includes(parsed.plainSha384), true);
});
