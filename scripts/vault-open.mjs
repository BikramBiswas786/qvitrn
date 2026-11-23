import { readFileSync, writeFileSync } from "node:fs";
import { openVault } from "../src/lib/qvitrn/vault-core.mjs";

const [keyPath, packPath, outPath] = process.argv.slice(2);
if (!keyPath || !packPath) {
  console.error("Usage: node scripts/vault-open.mjs vault-keys.json file.qvault [output]");
  process.exit(1);
}

const keys = JSON.parse(readFileSync(keyPath, "utf8"));
const pack = JSON.parse(readFileSync(packPath, "utf8"));
const opened = await openVault(pack, keys);
if (!opened.ok) {
  console.error(opened.detail);
  process.exit(2);
}
const dest = outPath || opened.name || "opened.bin";
writeFileSync(dest, opened.bytes);
console.log(`Opened ${opened.bytes.length} bytes to ${dest}`);
