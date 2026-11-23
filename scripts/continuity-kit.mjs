/**
 * Build a user-owned continuity folder from a .qvault.
 * The key file is not copied. Offline opening does not need Midnight.
 */
import { copyFileSync, mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const packPath = process.argv[2];
const outDir = process.argv[3] || "continuity-kit";
const receiptPath = process.argv[4];
if (!packPath) {
  console.error("usage: node scripts/continuity-kit.mjs file.qvault [out-dir] [receipt.json]");
  process.exit(2);
}
if (!existsSync(packPath)) {
  console.error("package not found");
  process.exit(2);
}
mkdirSync(outDir, { recursive: true });
copyFileSync(packPath, join(outDir, "package.qvault"));
if (existsSync("public/tools/open-vault.mjs")) copyFileSync("public/tools/open-vault.mjs", join(outDir, "open-vault.mjs"));
if (receiptPath && existsSync(receiptPath)) copyFileSync(receiptPath, join(outDir, "receipt.json"));
const note = `# Open this package without the website

This folder has the encrypted package. It does not have the key.

Keep \`vault-keys.json\` somewhere else. Anyone with both files can open the package.

1. Keep \`package.qvault\` and \`vault-keys.json\`.
2. Use \`open-vault.mjs\` in this folder, or the same file from the repository.
3. Run: \`node open-vault.mjs package.qvault vault-keys.json restored.bin\`
4. A Midnight receipt, if present, is a fingerprint of the package. It is not the file.

Losing the package or the key can make recovery impossible. This kit does not put the key next to the ciphertext.
`;
writeFileSync(join(outDir, "OPEN.md"), note);
const names = ["package.qvault", "open-vault.mjs", "OPEN.md"];
if (receiptPath && existsSync(receiptPath)) names.push("receipt.json");
if (names.some((name) => name.includes("vault-keys"))) {
  console.error("refusing to include a key file");
  process.exit(1);
}
console.log(names.join("\n"));
