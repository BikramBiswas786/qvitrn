import { createHash } from "node:crypto";
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "release", "vault-offline-1");
rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, "node_modules", "@noble"), { recursive: true });
cpSync(join(root, "scripts", "vault-open.mjs"), join(out, "vault-open.mjs"));
cpSync(join(root, "src", "lib", "qvitrn", "vault-core.mjs"), join(out, "vault-core.mjs"));
cpSync(join(root, "docs", "qvitrn", "VAULT-RECOVERY.md"), join(out, "VAULT-RECOVERY.md"));
for (const name of ["post-quantum", "hashes", "ciphers", "curves"]) {
  cpSync(join(root, "node_modules", "@noble", name), join(out, "node_modules", "@noble", name), { recursive: true });
}
writeFileSync(join(out, "VERSION"), "vault-offline-1\nvault-open@1\n");
const tar = join(root, "release", "vault-offline-1.tgz");
const packed = spawnSync("tar", ["-czf", tar, "-C", join(root, "release"), "vault-offline-1"], { encoding: "utf8" });
if (packed.status !== 0) {
  console.error(packed.stderr);
  process.exit(1);
}
const hash = createHash("sha256").update(readFileSync(tar)).digest("hex");
writeFileSync(join(root, "release", "vault-offline-1.tgz.sha256"), `${hash}  vault-offline-1.tgz\n`);
console.log(hash);
