import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { writeFileSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { generateVaultKeys, openVault, packSha384, predicateCanonical, predicateFile, sealVault, signPredicate, verifyPredicate, sha384Hex, checkPredicateAgainstNote } from "../src/lib/qvitrn/vault-core.mjs";

const keys = generateVaultKeys();
const plain = new TextEncoder().encode("A clause that must not be the thing on the topic.\n");
const pack = await sealVault({
  name: "clause.txt",
  mime: "text/plain",
  bytes: plain,
  recipientPublicKey: keys.kemPublicKey,
  signerPublicKey: keys.dsaPublicKey,
  signerSecretKey: keys.dsaSecretKey,
  xPublicKey: keys.xPublicKey,
  slhPublicKey: keys.slhPublicKey,
  slhSecretKey: keys.slhSecretKey,
});
const opened = await openVault(pack, keys);
assert.equal(opened.ok, true);
assert.equal(Buffer.from(opened.bytes).toString(), Buffer.from(plain).toString());

const canonical = predicateCanonical({ packSha384: packSha384(pack), plainSha384: pack.plainSha384, label: "Exhibit A" });
assert.equal(canonical.includes(plain.toString()), false);
const signed = signPredicate(canonical, keys.dsaSecretKey, keys.slhSecretKey);
assert.equal(verifyPredicate(canonical, keys.dsaPublicKey, signed.signature, keys.slhPublicKey, signed.slhSignature), true);
assert.equal(verifyPredicate(canonical + "x", keys.dsaPublicKey, signed.signature, keys.slhPublicKey, signed.slhSignature), false);

const dir = mkdtempSync(join(tmpdir(), "qv-open-"));
const qv = join(dir, "clause.qvault");
const keyFile = join(dir, "vault-keys.json");
writeFileSync(qv, JSON.stringify(pack));
writeFileSync(keyFile, JSON.stringify(keys));
const out = join(dir, "out.txt");
const run = spawnSync(process.execPath, ["scripts/seal/open-vault.mjs", qv, keyFile, out], { cwd: new URL("..", import.meta.url).pathname, encoding: "utf8" });
assert.equal(run.status, 0, run.stderr);
assert.equal(readFileSync(out, "utf8"), Buffer.from(plain).toString());
const tool = new URL("../public/tools/open-vault.mjs", import.meta.url);
const toolOut = join(dir, "tool.txt");
const toolRun = spawnSync(process.execPath, [tool.pathname, qv, keyFile, toolOut], { encoding: "utf8" });
assert.equal(toolRun.status, 0, toolRun.stderr);
assert.equal(readFileSync(toolOut, "utf8"), Buffer.from(plain).toString());
const toolBytes = readFileSync(tool);
const toolSha = createHash("sha384").update(toolBytes).digest("hex");
const sidecar = readFileSync(new URL("../public/tools/open-vault.sha384", import.meta.url), "utf8");
assert.equal(sidecar.startsWith(toolSha), true);

const signedFile = predicateFile({
  label: "Exhibit A",
  signature: signed.signature,
  slhSignature: signed.slhSignature,
  topic: "0.0.11345042",
  sequence: "1007",
});
const note = {
  v: "q-vitrn/vault-predicate@1",
  packSha384: packSha384(pack),
  plainSha384: pack.plainSha384,
  label: "Exhibit A",
  account: "0.0.1",
  signerPkSha384: sha384Hex(Buffer.from(keys.dsaPublicKey, "hex")),
  sigSha384: sha384Hex(Buffer.from(signed.signature, "hex")),
  slhSigSha384: sha384Hex(Buffer.from(signed.slhSignature, "hex")),
};
assert.equal(checkPredicateAgainstNote(note, pack, signedFile).ok, true);
const packageSigs = predicateFile({
  label: "Exhibit A",
  signature: pack.signature,
  slhSignature: pack.slhSignature,
  topic: "0.0.11345042",
  sequence: "1007",
});
assert.equal(checkPredicateAgainstNote(note, pack, packageSigs).ok, false);
const bad = { ...signedFile, signature: signedFile.signature.slice(0, -1) + (signedFile.signature.endsWith("a") ? "b" : "a") };
assert.equal(checkPredicateAgainstNote(note, pack, bad).ok, false);
const notePath = join(dir, "note.json");
const sidePath = join(dir, "clause.qpredicate.json");
writeFileSync(notePath, JSON.stringify(note));
writeFileSync(sidePath, JSON.stringify(signedFile));
const check = spawnSync(process.execPath, ["scripts/seal/check-predicate.mjs", qv, sidePath, "--note", notePath], {
  cwd: new URL("..", import.meta.url).pathname,
  encoding: "utf8",
});
assert.equal(check.status, 0, check.stderr);
assert.match(check.stdout, /predicate ok/);
const pub = new URL("../public/tools/check-predicate.mjs", import.meta.url);
const pubRun = spawnSync(process.execPath, [pub.pathname, qv, sidePath, "--note", notePath], { encoding: "utf8" });
assert.equal(pubRun.status, 0, pubRun.stderr);
const pubSha = createHash("sha384").update(readFileSync(pub)).digest("hex");
const pubSide = readFileSync(new URL("../public/tools/check-predicate.sha384", import.meta.url), "utf8");
assert.equal(pubSide.startsWith(pubSha), true);
const tamper = join(dir, "tampered.json");
writeFileSync(tamper, JSON.stringify({ ...note, label: "Exhibit B" }));
const denied = spawnSync(process.execPath, ["scripts/seal/check-predicate.mjs", qv, sidePath, "--note", tamper], {
  cwd: new URL("..", import.meta.url).pathname,
  encoding: "utf8",
});
assert.equal(denied.status, 1);
assert.match(denied.stderr, /label does not match/);
console.log("predicate and offline open ok");
