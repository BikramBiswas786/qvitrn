#!/usr/bin/env node
// Fetch the topic message and the drand round. Rebuild the beacon file from the
// HTTP response and compare its SHA-384 with the topic. This does not check the
// BLS signature against the group public key.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const sequence = process.argv[2];
if (!sequence) {
  console.error("usage: node scripts/verify-stage5.mjs <sequence>");
  process.exit(1);
}

const mirror = await fetch(
  `https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/${sequence}`,
);
if (!mirror.ok) {
  console.error(`mirror returned ${mirror.status}`);
  process.exit(1);
}
const row = await mirror.json();
const note = JSON.parse(Buffer.from(row.message, "base64").toString("utf8"));
if (note.round !== 6621327) {
  console.error("this message is not drand round 6621327");
  process.exit(1);
}
const pulseResponse = await fetch("https://api.drand.sh/public/6621327", {
  headers: { Accept: "application/json", "User-Agent": "qvitrn/1" },
});
if (!pulseResponse.ok) {
  console.error(`drand returned ${pulseResponse.status}`);
  process.exit(1);
}
const pulse = await pulseResponse.json();
const rebuilt = `{"chain":"https://api.drand.sh/public","qrng":false,"randomness":"${pulse.randomness}","round":${pulse.round},"signature":"${pulse.signature}","source":"drand"}\n`;
const rebuiltHash = createHash("sha384").update(rebuilt).digest("hex");
const fileBytes = readFileSync(new URL("../public/papers/stage5-beacon.json", import.meta.url));
const report = {
  sequence: row.sequence_number,
  hashMatch: note.sha384 === rebuiltHash,
  fileCopyMatch: fileBytes.equals(Buffer.from(rebuilt)),
  blsChecked: false,
  qrng: note.qrng,
  source: note.source,
};
console.log(JSON.stringify(report, null, 2));
if (!report.hashMatch || !report.fileCopyMatch || report.qrng !== false || report.blsChecked !== false) process.exit(1);
