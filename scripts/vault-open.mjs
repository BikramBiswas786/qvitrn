/**
 * Open a .qvault without the website.
 * node scripts/vault-open.mjs package.qvault vault-keys.json [out-file]
 * The secret stays in the key file. This script does not talk to Hedera.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { openVault } from "../src/lib/qvitrn/vault-core.mjs";

const [packPath, keyPath, outPath] = process.argv.slice(2);
if (!packPath || !keyPath) {
  console.error("usage: node scripts/vault-open.mjs package.qvault vault-keys.json [out-file]");
  process.exit(1);
}
const pack = JSON.parse(readFileSync(packPath, "utf8"));
const keys = JSON.parse(readFileSync(keyPath, "utf8"));
const opened = await openVault(pack, keys.kemSecretKey && keys.xSecretKey ? keys : keys.kemSecretKey);
if (!opened.ok) {
  console.error(opened.detail || "open failed");
  process.exit(1);
}
const dest = outPath || opened.name || "opened.bin";
writeFileSync(dest, opened.bytes);
console.log(`opened ${opened.bytes.length} bytes -> ${dest}`);
