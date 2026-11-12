import { readFileSync } from "node:fs";
import { verifyBundle } from "./envelope.mjs";

const file = process.argv[2];
if (!file) {
  console.error("usage: node src/lib/continuity/verify-bundle.mjs <bundle.json>");
  process.exit(2);
}
const report = verifyBundle(JSON.parse(readFileSync(file, "utf8")));
console.log(JSON.stringify(report, null, 2));
process.exit(report.ok ? 0 : 1);
