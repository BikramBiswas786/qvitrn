#!/usr/bin/env node
// Recompute the Stage 5 beacon file and compare it with one topic message.
// Then fetch that drand round. A match is a public pulse, not a quantum source.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const sequence = process.argv[2];
if (!sequence) {
  console.error("usage: node scripts/verify-stage5.mjs <sequence>");
  process.exit(1);
}

const bytes = readFileSync(new URL("../public/papers/stage5-beacon.json", import.meta.url));
if (bytes.at(-1) !== 0x0a) {
  console.error("stage5-beacon.json must end with one newline");
  process.exit(1);
}
const localHash = createHash("sha384").update(bytes).digest("hex");
const beacon = JSON.parse(bytes.toString("utf8"));
const mirror = await fetch(
  `https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/${sequence}`,
);
if (!mirror.ok) {
  console.error(`mirror returned ${mirror.status}`);
  process.exit(1);
}
const row = await mirror.json();
const note = JSON.parse(Buffer.from(row.message, "base64").toString("utf8"));
const pulseResponse = await fetch(`${beacon.chain}/${beacon.round}`, {
  headers: { Accept: "application/json", "User-Agent": "qvitrn/1" },
});
if (!pulseResponse.ok) {
  console.error(`drand returned ${pulseResponse.status}`);
  process.exit(1);
}
const pulse = await pulseResponse.json();
const report = {
  sequence: row.sequence_number,
  hashMatch: note.sha384 === localHash,
  roundMatch: pulse.round === beacon.round,
  randomnessMatch: pulse.randomness === beacon.randomness,
  signatureMatch: pulse.signature === beacon.signature,
  qrng: beacon.qrng,
  source: beacon.source,
};
console.log(JSON.stringify(report, null, 2));
if (!report.hashMatch || !report.roundMatch || !report.randomnessMatch || !report.signatureMatch || report.qrng !== false) {
  process.exit(1);
}
