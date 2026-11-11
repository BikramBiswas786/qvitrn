#!/usr/bin/env node
/**
 * Re-check an optional vault statement with no website.
 * The topic holds hashes. This file holds the signature bytes.
 * The signatures inside the .qvault sign the sealed package, not the statement.
 *
 *   node check-predicate.mjs file.qvault file.qpredicate.json --sequence 1007
 *   node check-predicate.mjs file.qvault file.qpredicate.json --note topic-message.json
 *
 * --note accepts the mirror JSON (message is base64) or the decoded note.
 * Default mirror: https://testnet.mirrornode.hedera.com
 * This process does not call qvitrn.vercel.app and does not open the file.
 */
import { readFileSync } from "node:fs";
import { checkPredicateAgainstNote } from "../../src/lib/qvitrn/vault-core.mjs";

const MIRROR = "https://testnet.mirrornode.hedera.com/api/v1";

function arg(name, fallback = "") {
  const i = process.argv.indexOf(name);
  if (i < 0 || !process.argv[i + 1]) return fallback;
  return process.argv[i + 1];
}

function decodeNote(raw) {
  if (raw && typeof raw.message === "string" && raw.v === undefined) {
    const text = Buffer.from(raw.message, "base64").toString("utf8");
    const note = JSON.parse(text);
    if (!note.topic && raw.topic_id) note.topic = raw.topic_id;
    if (!note.sequence && raw.sequence_number != null) note.sequence = String(raw.sequence_number);
    return note;
  }
  return raw;
}

async function loadNote(sidecar) {
  const notePath = arg("--note");
  if (notePath) return decodeNote(JSON.parse(readFileSync(notePath, "utf8")));
  const topic = arg("--topic", sidecar.topic || "0.0.11345042");
  const sequence = arg("--sequence", sidecar.sequence || "");
  if (!/^[1-9]\d*$/.test(String(sequence))) {
    throw new Error("Pass --sequence N or --note topic-message.json. The topic id alone is not a statement.");
  }
  if (!/^0\.0\.[1-9]\d*$/.test(topic)) throw new Error("Topic id is not a Hedera id.");
  const mirror = arg("--mirror", MIRROR).replace(/\/$/, "");
  const url = `${mirror}/topics/${topic}/messages/${sequence}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`Mirror ${res.status} for ${url}`);
  const body = await res.json();
  const note = decodeNote(body);
  note.topic = note.topic || topic;
  note.sequence = note.sequence || String(sequence);
  return note;
}

async function main() {
  const packPath = process.argv[2];
  const sidePath = process.argv[3];
  if (!packPath || !sidePath || packPath.startsWith("--") || sidePath.startsWith("--")) {
    console.error("usage: node check-predicate.mjs <file.qvault> <file.qpredicate.json> (--sequence N | --note topic-message.json) [--topic 0.0.11345042]");
    process.exit(2);
  }
  const pack = JSON.parse(readFileSync(packPath, "utf8"));
  const sidecar = JSON.parse(readFileSync(sidePath, "utf8"));
  const note = await loadNote(sidecar);
  const checked = checkPredicateAgainstNote(note, pack, sidecar);
  if (!checked.ok) {
    console.error(checked.detail);
    process.exit(1);
  }
  console.log(
    `predicate ok topic ${note.topic || arg("--topic", sidecar.topic || "")} sequence ${note.sequence || sidecar.sequence || ""} pack ${checked.packSha384}`,
  );
}

const invoked = process.argv[1] && process.argv[1].endsWith("check-predicate.mjs");
if (invoked) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
