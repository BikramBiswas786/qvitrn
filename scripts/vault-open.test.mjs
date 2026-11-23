import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, existsSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { generateVaultKeys, sealVault } from "../src/lib/qvitrn/vault-core.mjs";

const opener = new URL("./vault-open.mjs", import.meta.url);

function run(args) {
  return spawnSync(process.execPath, [opener.pathname, ...args], { encoding: "utf8" });
}

test("offline open restores, rejects a wrong key, and does not overwrite", async () => {
  const dir = mkdtempSync(join(tmpdir(), "vault open "));
  const nested = mkdtempSync(join(dir, "文件"));
  const keys = generateVaultKeys();
  const other = generateVaultKeys();
  const text = new TextEncoder().encode("synthetic restore");
  const pack = await sealVault({
    name: "note.txt",
    mime: "text/plain",
    bytes: text,
    recipientPublicKey: keys.kemPublicKey,
    signerPublicKey: keys.dsaPublicKey,
    signerSecretKey: keys.dsaSecretKey,
    xPublicKey: keys.xPublicKey,
    slhPublicKey: keys.slhPublicKey,
    slhSecretKey: keys.slhSecretKey,
  });
  const keyPath = join(nested, "vault-keys.json");
  const packPath = join(nested, "note file.qvault");
  const outPath = join(nested, "out file.txt");
  writeFileSync(keyPath, JSON.stringify(keys));
  writeFileSync(join(nested, "wrong.json"), JSON.stringify(other));
  writeFileSync(packPath, JSON.stringify(pack));

  const wrong = run([join(nested, "wrong.json"), packPath, outPath]);
  assert.equal(wrong.status, 2);
  assert.equal(existsSync(outPath), false);

  const opened = run([keyPath, packPath, outPath]);
  assert.equal(opened.status, 0, opened.stderr);
  assert.equal(readFileSync(outPath, "utf8"), "synthetic restore");
  const before = statSync(outPath).mtimeMs;
  const again = run([keyPath, packPath, outPath]);
  assert.equal(again.status, 3);
  assert.equal(statSync(outPath).mtimeMs, before);

  const replaced = run([keyPath, packPath, outPath, "--force"]);
  assert.equal(replaced.status, 0, replaced.stderr);
  assert.equal(readFileSync(outPath, "utf8"), "synthetic restore");

  const broken = { ...pack, ciphertext: `${pack.ciphertext.slice(0, -8)}AAAAAAAA` };
  const brokenPath = join(nested, "broken.qvault");
  const brokenOut = join(nested, "broken-out.txt");
  writeFileSync(brokenPath, JSON.stringify(broken));
  const tamper = run([keyPath, brokenPath, brokenOut]);
  assert.notEqual(tamper.status, 0);
  assert.equal(existsSync(brokenOut), false);

  const renamed = { ...pack, name: "other.txt" };
  const renamedOut = join(nested, "renamed-out.txt");
  writeFileSync(join(nested, "renamed.qvault"), JSON.stringify(renamed));
  const meta = run([keyPath, join(nested, "renamed.qvault"), renamedOut]);
  assert.notEqual(meta.status, 0);
  assert.equal(existsSync(renamedOut), false);

  const cutOut = join(nested, "cut-out.txt");
  writeFileSync(join(nested, "cut.qvault"), JSON.stringify(pack).slice(0, 40));
  const cut = run([keyPath, join(nested, "cut.qvault"), cutOut]);
  assert.notEqual(cut.status, 0);
  assert.equal(existsSync(cutOut), false);

  const unknownOut = join(nested, "unknown-out.txt");
  writeFileSync(join(nested, "unknown.qvault"), JSON.stringify({ ...pack, v: "q-vitrn/vault@9" }));
  const unknown = run([keyPath, join(nested, "unknown.qvault"), unknownOut]);
  assert.notEqual(unknown.status, 0);
  assert.equal(existsSync(unknownOut), false);

  const version = run(["--version"]);
  assert.equal(version.status, 0);
  assert.match(version.stdout, /vault-open@1/);
  assert.equal(readFileSync(new URL("./vault-open.mjs", import.meta.url), "utf8").includes("fetch("), false);
});
