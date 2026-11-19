/**
 * Recompile the public Compact sources with toolchain 0.36.1 and compare hashes.
 * Exits nonzero on any mismatch. Does not deploy and does not start a proof server.
 */
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const recordPath = join(root, "public/papers/compact-build.json");
const record = JSON.parse(readFileSync(recordPath, "utf8"));
let failed = 0;

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function check(name, actual, expected) {
  const ok = actual === expected;
  console.log(`${ok ? "PASS" : "FAIL"} ${name}`);
  if (!ok) {
    console.log(`  expected ${expected}`);
    console.log(`  actual   ${actual}`);
    failed += 1;
  }
}

const version = execFileSync("compact", ["compile", "--version"], { encoding: "utf8" });
check("toolchain 0.36.1", version.includes("0.36.1") ? "0.36.1" : version.trim(), "0.36.1");

const sentence = "qvitrn/midnight-epoch-commit@1\nThe public SHA-256 of this sentence is the contract state.";
check("epoch sentence", sha256(sentence), "6703ccf7091af2fe3a09b8b7e27811ba14edc8b17e930571f685e7654fe66a2b");

const work = mkdtempSync(join(tmpdir(), "qvitrn-compact-"));
try {
  for (const [name, source] of Object.entries(record.sources)) {
    const sourcePath = join(root, "public/papers", name);
    check(`${name} source`, sha256(readFileSync(sourcePath)), source.sha256);
    const out = join(work, name.replace(/\.compact$/, ""));
    execFileSync("compact", ["compile", sourcePath, out], { stdio: "inherit" });
    for (const [file, expected] of Object.entries(source.artifacts)) {
      check(`${name} ${file}`, sha256(readFileSync(join(out, file))), expected);
    }
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}

if (record.deployedCell?.identityProven !== false) {
  console.log("FAIL deployed cell must stay unproven until a fresh deploy is recorded");
  failed += 1;
} else {
  console.log("PASS legacy cell is marked unproven");
}

if (failed) {
  console.log(`FAIL ${failed}`);
  process.exit(1);
}
console.log("PASS verify-build");
