import { readFileSync } from "node:fs";
import { verifyBundle } from "./envelope.mjs";

const [file, rootFile, ownerFingerprint] = process.argv.slice(2);
if (!file) {
  console.error("usage: node src/lib/continuity/verify-bundle.mjs <bundle.json> [trust-root.json <owner-fingerprint>]");
  console.error("Without a trust root and the owner fingerprint you got from the owner, a pass is self-consistent only.");
  process.exit(2);
}
let trust;
if (rootFile) {
  const loaded = JSON.parse(readFileSync(rootFile, "utf8"));
  const root = loaded.root ?? loaded;
  if (!ownerFingerprint) {
    console.error("give the owner fingerprint you got from the owner, not the one in the file");
    process.exit(2);
  }
  trust = { root, ownerFingerprint };
}
const report = verifyBundle(JSON.parse(readFileSync(file, "utf8")), trust);
console.log(JSON.stringify(report, null, 2));
process.exit(report.ok ? 0 : 1);
