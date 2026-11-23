import { existsSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";

export const VAULT_OPEN_VERSION = "vault-open@1";

const here = dirname(fileURLToPath(import.meta.url));
const bundled = join(here, "vault-core.mjs");
const core = existsSync(bundled) ? bundled : join(here, "../src/lib/qvitrn/vault-core.mjs");
const { openVault } = await import(pathToFileURL(core).href);

const args = process.argv.slice(2).filter((arg) => arg !== "--force");
const force = process.argv.includes("--force");
if (args.includes("--version")) {
  console.log(VAULT_OPEN_VERSION);
  process.exit(0);
}
const [keyPath, packPath, outPath] = args;
if (!keyPath || !packPath) {
  console.error("Usage: node scripts/vault-open.mjs vault-keys.json file.qvault [output] [--force]");
  process.exit(1);
}

let keys;
let pack;
try {
  keys = JSON.parse(readFileSync(keyPath, "utf8"));
  pack = JSON.parse(readFileSync(packPath, "utf8"));
} catch (cause) {
  console.error(cause instanceof Error ? cause.message : "The key or package could not be read.");
  process.exit(2);
}

const opened = await openVault(pack, keys);
if (!opened.ok) {
  console.error(opened.detail);
  process.exit(2);
}
const dest = outPath || opened.name || "opened.bin";
if (existsSync(dest) && !force) {
  console.error("Output already exists. Pass --force to replace it. Nothing was written.");
  process.exit(3);
}
const partial = `${dest}.${process.pid}.partial`;
try {
  writeFileSync(partial, opened.bytes, { flag: "wx" });
  renameSync(partial, dest);
} catch (cause) {
  try {
    unlinkSync(partial);
  } catch {
    /* no partial to remove */
  }
  console.error(cause instanceof Error ? cause.message : "The file was not written.");
  process.exit(4);
}
console.log(`Opened ${opened.bytes.length} bytes to ${dest}`);
