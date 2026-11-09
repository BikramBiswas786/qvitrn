/** Generate tools/verify.mjs (and the site copy public/tools/verify.mjs) from seal-core.mjs + verify-cli.mjs. */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
const root = new URL("../../", import.meta.url);
const core = readFileSync(new URL("src/lib/qvitrn/seal-core.mjs", root), "utf8");
const cli = readFileSync(new URL("scripts/seal/verify-cli.mjs", root), "utf8");
const body = core.replace(/^import .*;\n/gm, "");
const out = `#!/usr/bin/env node
/**
 * q-vitrn/seal@1 standalone verifier. GENERATED from src/lib/qvitrn/seal-core.mjs and
 * scripts/seal/verify-cli.mjs by scripts/seal/build-verify.mjs; do not edit by hand.
 * Spec: docs/qvitrn/SEAL-SPEC.md. Talks only to the mirror node you pass.
 */
import { sha384 } from "@noble/hashes/sha2.js";
import { ml_dsa65, ml_dsa87 } from "@noble/post-quantum/ml-dsa.js";
${body}
${cli}`;
const check = process.argv.includes("--check");
for (const rel of ["tools/verify.mjs", "public/tools/verify.mjs"]) {
  const url = new URL(rel, root);
  if (check) {
    if (readFileSync(url, "utf8") !== out) {
      console.error(`${rel} is stale; run node scripts/seal/build-verify.mjs`);
      process.exit(1);
    }
    continue;
  }
  mkdirSync(new URL(".", url), { recursive: true });
  writeFileSync(url, out, { mode: 0o755 });
}
const spec = readFileSync(new URL("docs/qvitrn/SEAL-SPEC.md", root), "utf8");
const specOut = new URL("public/tools/SEAL-SPEC.md", root);
if (check) {
  if (readFileSync(specOut, "utf8") !== spec) {
    console.error("public/tools/SEAL-SPEC.md is stale; run node scripts/seal/build-verify.mjs");
    process.exit(1);
  }
} else writeFileSync(specOut, spec);
console.log(check ? "verify.mjs is up to date" : "wrote tools/verify.mjs and public/tools/verify.mjs");
