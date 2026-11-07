#!/usr/bin/env node
// Recompute the Stage 3 binding hash and compare it to one topic message.
// Does not submit. Does not read a private key.
// Sequence 28 is the older counts-only hash and is not rewritten.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const TOPIC = "0.0.11345042";
const MIRROR = "https://testnet.mirrornode.hedera.com";
const sequence = process.argv[2];
if (!sequence) {
  console.error("usage: node scripts/verify-stage3.mjs <sequence>");
  process.exit(1);
}

const bindingPath = new URL("../public/papers/stage3-binding.json", import.meta.url);
const bytes = readFileSync(bindingPath);
if (bytes.at(-1) !== 0x0a) {
  console.error("stage3-binding.json must end with one newline");
  process.exit(1);
}
const localHash = createHash("sha384").update(bytes).digest("hex");
const binding = JSON.parse(bytes.toString("utf8"));

const url = `${MIRROR}/api/v1/topics/${TOPIC}/messages/${sequence}`;
const response = await fetch(url);
if (!response.ok) {
  console.error(`mirror returned ${response.status}`);
  process.exit(1);
}
const row = await response.json();
const text = Buffer.from(row.message, "base64").toString("utf8");
const note = JSON.parse(text);
const same = note.sha384 === localHash;
console.log(
  JSON.stringify(
    {
      sequence: row.sequence_number,
      consensus: row.consensus_timestamp,
      priorSequence: note.priorSequence ?? null,
      sha384: note.sha384 ?? null,
      localHash,
      match: same,
      provesHardware: note.provesHardware ?? null,
      counts: binding.counts,
      jobId: binding.jobId,
      hashscan: `https://hashscan.io/testnet/topic/${TOPIC}`,
    },
    null,
    2,
  ),
);
if (!same) process.exit(1);
