/** Build RELEASE.json from the files on disk. Does not sign. Existing .sig files stay. */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "../../public/tools");
const files = ["open-vault.mjs", "check-predicate.mjs", "verify.mjs"].map((path) => {
  const sha384 = createHash("sha384").update(readFileSync(join(root, path))).digest("hex");
  const checksum = `${sha384}  ${path}\n`;
  writeFileSync(join(root, path.replace(/\.mjs$/, ".sha384")), checksum);
  const sig = path.replace(/\.mjs$/, ".sig");
  return { path, sha384, sig: existsSync(join(root, sig)) ? sig : null };
});
const release = {
  v: "q-vitrn/release@1",
  date: "2026-11-12",
  account: "0.0.10015230",
  evm: "0x620b69e63699edf397146d1306e38fc9f289f981",
  scheme: "EIP-191 personal_sign",
  not: "Each signed file recovers to the testnet operator. That is not an independent audit and not a signed binary. Hedera public mirror /api/v1/files returns 404 for vault files; bytes are a FileContentsQuery. verify.mjs is hashed. Its signature is absent because the operator key is not readable from this desk.",
  files,
};
writeFileSync(join(root, "RELEASE.json"), JSON.stringify(release, null, 2) + "\n");
console.log("release written", files.map((file) => `${file.path}:${file.sig ? "signed" : "hash-only"}`).join(" "));
