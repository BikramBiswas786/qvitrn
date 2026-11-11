#!/usr/bin/env node
/**
 * Open a .qvault with no server and no website.
 *   node scripts/seal/open-vault.mjs <file.qvault> <vault-keys.json> [out]
 * The key file never leaves this process.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { openVault } from "../../src/lib/qvitrn/vault-core.mjs";

const packPath = process.argv[2];
const keyPath = process.argv[3];
const outPath = process.argv[4];
if (!packPath || !keyPath) {
  console.error("usage: node scripts/seal/open-vault.mjs <file.qvault> <vault-keys.json> [out]");
  process.exit(2);
}
const pack = JSON.parse(readFileSync(packPath, "utf8"));
const secret = JSON.parse(readFileSync(keyPath, "utf8"));
const opened = await openVault(pack, secret);
if (!opened.ok) {
  console.error(opened.detail);
  process.exit(1);
}
const dest = outPath || opened.name || "opened.bin";
writeFileSync(dest, opened.bytes);
console.log(`opened ${opened.bytes.length} bytes sha384 ${opened.plainSha384} -> ${dest}`);
