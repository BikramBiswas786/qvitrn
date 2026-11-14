import test from "node:test";
import assert from "node:assert/strict";
import { ANCHOR_TOPIC, anchorText, ledgerTrust, readAnchor, trustDigest } from "./anchor.mjs";
import { createCat5Signer, makeCat5, verifyCat5 } from "../models/models.mjs";

/** A fake mirror that serves `rows` (topic -> seq -> text) the way the Hedera mirror does. @param {Record<string, Record<string, string>>} rows */
function fakeMirror(rows) {
  return async (/** @type {string} */ url) => {
    const m = /\/api\/v1\/topics\/([^/]+)\/messages\/(\d+)$/.exec(new URL(url).pathname);
    const text = m && rows[m[1]]?.[m[2]];
    if (!text) return new Response("{}", { status: 404 });
    return new Response(JSON.stringify({ message: Buffer.from(text).toString("base64"), consensus_timestamp: "1794300000.000000001", sequence_number: Number(m[2]) }), { status: 200 });
  };
}

test("anchor: one message under 1,024 bytes; ledger trust reads the owner from the witness topic", async () => {
  const signer = createCat5Signer();
  const text = anchorText(signer.trust.root);
  assert.ok(new TextEncoder().encode(text).length < 1024);
  const fetchImpl = fakeMirror({ [ANCHOR_TOPIC]: { 7: text } });
  const got = await ledgerTrust(signer.trust.root, { seq: 7, fetchImpl });
  assert.equal(got.ok, true, got.detail);
  assert.equal(got.trust?.ownerFingerprint, signer.trust.root.ownerFingerprint);
  const pair = makeCat5(signer, { digest: "ab".repeat(48) });
  const verdict = verifyCat5(pair, got.trust, { digest: "ab".repeat(48) });
  assert.equal(verdict.ok, true);
  assert.equal(verdict.assurance, "ledger-pinned");
  assert.match(verdict.detail, /announced on the ledger at 0\.0\.11384804#7/);
  // the same pair with only the carried keys stays "self-consistent only"
  assert.equal(verifyCat5(pair).assurance, "self-consistent only");
});

test("anchor: a different trust-root file, another owner, another topic, or a non-anchor message are refused", async () => {
  const real = createCat5Signer();
  const attacker = createCat5Signer();
  const fetchImpl = fakeMirror({ [ANCHOR_TOPIC]: { 7: anchorText(real.trust.root), 8: "hello", 9: anchorText(attacker.trust.root) }, "0.0.999": { 1: anchorText(attacker.trust.root) } });
  // attacker's root against the real anchor
  assert.equal((await ledgerTrust(attacker.trust.root, { seq: 7, fetchImpl })).ok, false);
  // a re-signed copy of the real root (same owner, extra pin) does not hash to the announced digest
  const edited = { ...real.trust.root, pins: [...real.trust.root.pins, { purpose: "model-cat5/ML-DSA-87", algorithm: "ML-DSA-87", fingerprint: attacker.trust.root.pins[0].fingerprint }] };
  assert.notEqual(trustDigest(edited), trustDigest(real.trust.root));
  assert.match(String((await ledgerTrust(edited, { seq: 7, fetchImpl })).detail), /not the one announced/);
  // anchors on any other topic are not read
  assert.match(String((await ledgerTrust(attacker.trust.root, { seq: 1, topic: "0.0.999", fetchImpl })).detail), /witness topic/);
  assert.match(String((await readAnchor({ seq: 8, fetchImpl })).detail), /not a qv-trust-anchor@1/);
  assert.equal((await readAnchor({ seq: 99, fetchImpl })).ok, false);
  // an attacker's own anchor makes the attacker's keys ledger-pinned as the attacker, never as the real owner
  const theirs = await ledgerTrust(attacker.trust.root, { seq: 9, fetchImpl });
  assert.equal(theirs.ok, true);
  const forged = makeCat5(attacker, { digest: "cd".repeat(48) });
  const underReal = await ledgerTrust(real.trust.root, { seq: 7, fetchImpl });
  assert.equal(verifyCat5(forged, underReal.trust).ok, false);
  // only the public mirror host is contacted
  assert.equal((await readAnchor({ seq: 7, mirror: "https://evil.example", fetchImpl })).ok, false);
});
