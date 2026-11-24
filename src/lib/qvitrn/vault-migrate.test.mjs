import assert from "node:assert/strict";
import test from "node:test";
import { generateVaultKeys, openVault, packSha384, rewrapVault, sealVault, verifyVaultPack } from "./vault-core.mjs";

test("rewrap keeps the plaintext, links both package fingerprints, and refuses a downgrade", async () => {
  const keys = generateVaultKeys();
  const next = generateVaultKeys();
  const plain = new TextEncoder().encode("synthetic migrate");
  const pack = await sealVault({
    name: "note.txt",
    mime: "text/plain",
    bytes: plain,
    recipientPublicKey: keys.kemPublicKey,
    signerSecretKey: keys.dsaSecretKey,
    signerPublicKey: keys.dsaPublicKey,
    xPublicKey: keys.xPublicKey,
    slhPublicKey: keys.slhPublicKey,
    slhSecretKey: keys.slhSecretKey,
  });
  const moved = await rewrapVault(pack, keys, next);
  assert.equal(moved.ok, true);
  assert.equal(moved.link.fromVersion, "q-vitrn/vault@2");
  assert.equal(moved.link.toVersion, "q-vitrn/vault@2");
  assert.equal(moved.link.fromSha384, packSha384(pack));
  assert.notEqual(moved.link.fromSha384, moved.link.toSha384);
  assert.equal(JSON.stringify(moved.link).includes(keys.kemSecretKey), false);
  const opened = await openVault(moved.pack, next);
  assert.equal(opened.ok, true);
  assert.equal(opened.plainSha384, moved.link.plainSha384);
  const oldStill = await openVault(pack, keys);
  assert.equal(oldStill.ok, true);
  const dropped = { ...next };
  delete dropped.xPublicKey;
  delete dropped.slhPublicKey;
  delete dropped.slhSecretKey;
  const refused = await rewrapVault(pack, keys, dropped);
  assert.equal(refused.ok, false);
});

test("an unknown version is refused and writes no plaintext", async () => {
  const keys = generateVaultKeys();
  const pack = await sealVault({
    name: "note.txt",
    mime: "text/plain",
    bytes: new TextEncoder().encode("x"),
    recipientPublicKey: keys.kemPublicKey,
    signerSecretKey: keys.dsaSecretKey,
    signerPublicKey: keys.dsaPublicKey,
    xPublicKey: keys.xPublicKey,
    slhPublicKey: keys.slhPublicKey,
    slhSecretKey: keys.slhSecretKey,
  });
  const unknown = { ...pack, v: "q-vitrn/vault@0" };
  const checked = verifyVaultPack(unknown);
  assert.equal(checked.ok, false);
  const opened = await openVault(unknown, keys);
  assert.equal(opened.ok, false);
  assert.equal(opened.bytes, undefined);
});
