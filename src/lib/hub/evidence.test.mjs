/* eslint-disable @typescript-eslint/ban-ts-comment -- test fixtures are untyped, as in src/seats/starknet/boundary.test.mjs */
// @ts-nocheck
// Evidence desk regression tests (P0 item 1). The mirror is mocked: no network, no writes.
import assert from "node:assert/strict";
import test from "node:test";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { readFileSync } from "node:fs";
import { evaluateEvidence, canonicalJobText, sha384Bytes, sha384Text, hubReceiptV2Canonical, hubAnchorFromRow, rosterCommitment, shortFingerprint, STATES } from "./evidence.mjs";
import { existedCanonical } from "./desk.mjs";

const enc = new TextEncoder();
const DESK = "0.0.10015230";

function keypair(byte) {
  const keys = ml_dsa65.keygen(new Uint8Array(32).fill(byte));
  return { publicKey: keys.publicKey, secretKey: keys.secretKey, publicKeyHex: bytesToHex(keys.publicKey) };
}

/** Same as commitmentOf(rosterDocument(publicKey)) in src/lib/qvitrn/anchor.ts. */
function pkCommitment(publicKey) {
  return sha384Text(`q-vitrn/roster@1\n${sha384Bytes(publicKey)}`);
}

function job(purpose, payloadSha384) {
  return {
    schema: "q-vitrn/job@1",
    tool: "file_proof",
    payeeAccountId: DESK,
    computeUnits: 0,
    rateMicroUsd: 0,
    purpose,
    nonce: "nonce12345",
    payloadSha384,
  };
}

/** A real qv-hub-receipt@1, built the way hub.counsel.tsx builds it at 4d39887. */
function hubV1({ keys, fileName, bytes, claim, signedAt, sequence }) {
  const sha384 = sha384Bytes(bytes);
  const signedJob = job(claim, sha384);
  const signature = bytesToHex(ml_dsa65.sign(enc.encode(canonicalJobText(signedJob)), keys.secretKey, { extraEntropy: false }));
  return {
    schema: "qv-hub-receipt@1",
    desk: "counsel",
    fileName,
    statement: claim,
    sha384,
    signedAt,
    signers: [{ role: "claimant", publicKey: keys.publicKeyHex, signature, job: signedJob }],
    logs: sequence
      ? [{ network: "hedera-testnet", topicId: "0.0.11345042", status: "anchored", sequence, transactionId: `${DESK}@1795855252.000000001` }]
      : [{ network: "hedera-testnet", topicId: "0.0.11345042", status: "not-written", detail: "Nothing was written. The operator key is not set. No sequence." }],
  };
}

/**
 * Mocked mirror: replays desk-written anchors by sequence, shaped like a findSeal hit.
 * @param {Record<string, { payload: string, publicKey?: Uint8Array, writer?: string, intent?: string }>} anchors
 */
function mirror(anchors) {
  return async ({ sequence }) => {
    const row = anchors[sequence];
    if (!row) return { ok: true, hits: [], scanned: 25 };
    return {
      ok: true,
      scanned: 25,
      hits: [
        {
          sequence: Number(sequence),
          consensus: "1795855252.201519538",
          tool: "file_proof",
          circ: "job",
          payee: DESK,
          gross: 0,
          matched: "payload",
          payload: row.payload,
          intent: row.intent ?? "",
          pk: row.noPk ? "" : row.publicKey ? pkCommitment(row.publicKey) : "",
          writer: row.writer ?? DESK,
          trusted: (row.writer ?? DESK) === DESK,
        },
      ],
    };
  };
}

const fileA = enc.encode("Lab note A, filed before the grant application.\n");
const fileB = enc.encode("Someone else's document B.\n");
const shaB = sha384Bytes(fileB);

test("a @1 receipt edited to point at file B fails with its own cause", async () => {
  const alice = keypair(1);
  const owner = keypair(2);
  const receipt = hubV1({ keys: alice, fileName: "a.pdf", bytes: fileA, claim: "Filed before the grant", signedAt: "2026-11-01T10:00:00.000Z", sequence: "1101" });
  // Edit only the unsigned top-level fields: B's hash, B's log line, a new date and a new claim.
  const tampered = {
    ...receipt,
    sha384: shaB,
    statement: "B existed on 1 Jan 2026",
    signedAt: "2026-01-01T00:00:00.000Z",
    logs: [{ ...receipt.logs[0], sequence: "1320" }],
  };
  // The mock mirror has a genuine desk anchor of B at 1320, from B's real owner.
  const lookup = mirror({ 1320: { payload: shaB, publicKey: owner.publicKey } });
  const result = await evaluateEvidence({ raw: JSON.stringify(tampered), file: { sha384: shaB, text: "" }, lookup });
  const seen = `desk said "${result.sentence}" with rows ${JSON.stringify(result.rows)}`;
  assert.notEqual(result.tone, "pass", `must not pass; ${seen}`);
  assert.notEqual(result.tone, "pending", `must not be pending; ${seen}`);
  assert.equal(result.tone, "fail", `must be a failure; ${seen}`);
  assert.equal(result.cause, "signed-hash-mismatch", "the cause is that the signed job is for a different file");
  assert.doesNotMatch(result.sentence, /on the log\.$/);
  assert.notEqual(result.rows.file, "Matches", "the file row must not say Matches for a hash the signature never covered");
});

test("a verdict never says No match while the signature and file rows both say Matches", async () => {
  const alice = keypair(3);
  const cases = {
    "not written": hubV1({ keys: alice, fileName: "a.pdf", bytes: fileA, claim: "Filed", signedAt: "2026-11-01T10:00:00.000Z" }),
    "anchored, mirror silent": hubV1({ keys: alice, fileName: "a.pdf", bytes: fileA, claim: "Filed", signedAt: "2026-11-01T10:00:00.000Z", sequence: "1999" }),
    anchored: hubV1({ keys: alice, fileName: "a.pdf", bytes: fileA, claim: "Filed", signedAt: "2026-11-01T10:00:00.000Z", sequence: "1200" }),
  };
  const lookup = mirror({ 1200: { payload: sha384Bytes(fileA), publicKey: alice.publicKey } });
  for (const [name, receipt] of Object.entries(cases)) {
    const result = await evaluateEvidence({ raw: JSON.stringify(receipt), file: { sha384: sha384Bytes(fileA), text: "" }, lookup });
    const bothMatch = result.rows.signature === "Matches" && result.rows.file === "Matches";
    assert.equal(bothMatch && /No match/.test(result.sentence), false, `${name}: "${result.sentence}" contradicts rows ${JSON.stringify(result.rows)}`);
    assert.equal(typeof result.cause, "string", `${name}: every verdict states its cause`);
    assert.ok(["pass", "amber", "fail", "pending"].includes(result.tone), `${name}: one verdict tone`);
  }
});

test("a valid @1 hub receipt is amber, never green", async () => {
  const alice = keypair(4);
  const receipt = hubV1({ keys: alice, fileName: "a.pdf", bytes: fileA, claim: "Filed", signedAt: "2026-11-01T10:00:00.000Z", sequence: "1200" });
  // Fixture: a mocked desk-written row whose payload equals the signed job's file hash.
  // No genuine qv-hub-receipt@1 with a live sequence was found in fixtures or run folders.
  const lookup = mirror({ 1200: { payload: sha384Bytes(fileA), publicKey: alice.publicKey } });
  const result = await evaluateEvidence({ raw: JSON.stringify(receipt), file: { sha384: sha384Bytes(fileA), text: "" }, lookup });
  assert.equal(result.tone, "amber", `desk said "${result.sentence}" with rows ${JSON.stringify(result.rows)}`);
  assert.equal(
    result.sentence,
    "Older receipt format. The signature covers the file fingerprint inside the job, but not the receipt's own fingerprint, file name, date or log line, so this check can't tie the file to the log. Re-issue it on the current desk.",
  );
});

test("a self-signed @1 over file B pointing at sequence 1320 is red", async () => {
  const attacker = keypair(5);
  const receipt = hubV1({
    keys: attacker,
    fileName: "b.pdf",
    bytes: fileB,
    claim: "B existed on 1 Jan 2026",
    signedAt: "2026-01-01T00:00:00.000Z",
    sequence: "1320",
  });
  const lookup = mirror({ 1320: { payload: "0".repeat(96), publicKey: keypair(6).publicKey, writer: "0.0.11396212" } });
  const result = await evaluateEvidence({ raw: JSON.stringify(receipt), file: { sha384: sha384Bytes(fileB), text: "" }, lookup });
  assert.equal(result.tone, "fail", result.sentence);
  assert.equal(result.sentence, STATES.notOnLog.headline);
  assert.equal(result.rows.log, "Log row doesn't match this receipt");
});

test("an @1 row with a matching payload and an untrusted writer is red", async () => {
  const alice = keypair(7);
  const receipt = hubV1({ keys: alice, fileName: "a.pdf", bytes: fileA, claim: "Filed", signedAt: "2026-11-01T10:00:00.000Z", sequence: "1200" });
  const lookup = mirror({ 1200: { payload: sha384Bytes(fileA), publicKey: alice.publicKey, writer: "0.0.11396212" } });
  const result = await evaluateEvidence({ raw: JSON.stringify(receipt), file: { sha384: sha384Bytes(fileA), text: "" }, lookup });
  assert.equal(result.tone, "fail", result.sentence);
  assert.equal(result.sentence, STATES.notOnLog.headline);
  assert.equal(result.rows.log, "Log row doesn't match this receipt");
});

test("an @1 row with a trusted writer and a different payload is red", async () => {
  const alice = keypair(8);
  const receipt = hubV1({ keys: alice, fileName: "a.pdf", bytes: fileA, claim: "Filed", signedAt: "2026-11-01T10:00:00.000Z", sequence: "1200" });
  const lookup = mirror({ 1200: { payload: sha384Bytes(fileB), publicKey: alice.publicKey } });
  const result = await evaluateEvidence({ raw: JSON.stringify(receipt), file: { sha384: sha384Bytes(fileA), text: "" }, lookup });
  assert.equal(result.tone, "fail", result.sentence);
  assert.equal(result.sentence, STATES.notOnLog.headline);
  assert.equal(result.rows.log, "Log row doesn't match this receipt");
});

// ---- qv-hub-receipt@2 ----

/** A qv-hub-receipt@2, signed the way signJobForReceipt in write.ts signs it. */
function hubV2({ keys, fileName, bytes, claim, signedAt, sequence }) {
  const sha384 = sha384Bytes(bytes);
  const signedJob = job(claim, sha384);
  const signature = bytesToHex(ml_dsa65.sign(enc.encode(canonicalJobText(signedJob)), keys.secretKey, { extraEntropy: false }));
  const unsigned = {
    schema: "qv-hub-receipt@2",
    desk: "counsel",
    fileName,
    statement: claim,
    sha384,
    signedAt,
    signers: [{ role: "claimant", publicKey: keys.publicKeyHex, signature, job: signedJob }],
    logs: sequence
      ? [{ network: "hedera-testnet", topicId: "0.0.11345042", status: "anchored", sequence, transactionId: `${DESK}@1795855252.000000001` }]
      : [{ network: "hedera-testnet", topicId: "0.0.11345042", status: "not-written", detail: "Nothing was written. The operator key is not set. No sequence." }],
  };
  const receiptSignature = bytesToHex(ml_dsa65.sign(enc.encode(hubReceiptV2Canonical(unsigned)), keys.secretKey, { extraEntropy: false }));
  return { ...unsigned, signers: [{ ...unsigned.signers[0], receiptSignature }], _job: signedJob };
}

function strip(receipt) {
  const { _job, ...rest } = receipt;
  return rest;
}

const shaA = sha384Bytes(fileA);
const intentOf = (j) => sha384Bytes(enc.encode(canonicalJobText(j)));

async function check(receipt, lookup, bytes = fileA) {
  return evaluateEvidence({ raw: JSON.stringify(strip(receipt)), file: { sha384: sha384Bytes(bytes), text: "" }, lookup });
}

test("@2 pass: file, signed job, receipt fingerprint, anchor payload, intent and key commitment all agree", async () => {
  const alice = keypair(10);
  const receipt = hubV2({ keys: alice, fileName: "a.pdf", bytes: fileA, claim: "Filed", signedAt: "2026-11-01T10:00:00.000Z", sequence: "1500" });
  const lookup = mirror({ 1500: { payload: shaA, publicKey: alice.publicKey, intent: intentOf(receipt._job) } });
  const result = await check(receipt, lookup);
  assert.equal(result.tone, "pass", result.sentence);
  assert.equal(result.label, "Pass");
  const fp = shortFingerprint(alice.publicKeyHex);
  assert.match(fp, /^[0-9a-f]{4}…[0-9a-f]{4}$/);
  assert.equal(
    result.sentence,
    `This file matches the fingerprint signed by key ${fp} and recorded at sequence 1500 on the test network on 28 Nov 2026, 14:10 IST. It doesn't confirm who holds that key, and it isn't legal evidence.`,
  );
  assert.deepEqual(result.fingerprints, [fp]);
});

test("@2: editing any signed field fails the signature", async () => {
  const alice = keypair(11);
  const receipt = hubV2({ keys: alice, fileName: "a.pdf", bytes: fileA, claim: "Filed", signedAt: "2026-11-01T10:00:00.000Z", sequence: "1500" });
  const lookup = mirror({ 1500: { payload: shaA, publicKey: alice.publicKey }, 1320: { payload: shaB, publicKey: keypair(12).publicKey } });
  const edits = {
    sha384: { ...receipt, sha384: shaB },
    statement: { ...receipt, statement: "Something else" },
    signedAt: { ...receipt, signedAt: "2026-01-01T00:00:00.000Z" },
    fileName: { ...receipt, fileName: "b.pdf" },
    logs: { ...receipt, logs: [{ ...receipt.logs[0], sequence: "1320" }] },
  };
  for (const [field, edited] of Object.entries(edits)) {
    const result = await check(edited, lookup, field === "sha384" || field === "logs" ? fileB : fileA);
    assert.equal(result.tone, "fail", `${field}: ${result.sentence}`);
    assert.equal(result.cause, "bad-signature", field);
    assert.equal(result.sentence, STATES.badSignature.headline);
  }
});

test("@2 red and amber states each carry their own cause", async () => {
  const alice = keypair(13);
  const other = keypair(14);
  const receipt = hubV2({ keys: alice, fileName: "a.pdf", bytes: fileA, claim: "Filed", signedAt: "2026-11-01T10:00:00.000Z", sequence: "1600" });
  const run = (anchors, bytes) => check(receipt, mirror(anchors), bytes);
  const cases = [
    ["wrong file", await run({ 1600: { payload: shaA, publicKey: alice.publicKey } }, fileB), "fail", "file-mismatch", STATES.wrongFile.headline],
    ["anchor without pk", await run({ 1600: { payload: shaA, publicKey: alice.publicKey, noPk: true } }), "amber", "anchor-no-pk", STATES.noPk.headline],
    ["anchor with another key", await run({ 1600: { payload: shaA, publicKey: other.publicKey } }), "fail", "key-mismatch", STATES.keyOrWriter.headline],
    ["anchor by a non-desk writer", await run({ 1600: { payload: shaA, publicKey: alice.publicKey, writer: "0.0.11396212" } }), "fail", "untrusted-writer", STATES.keyOrWriter.headline],
    ["anchor with another hash", await run({ 1600: { payload: shaB, publicKey: alice.publicKey } }), "fail", "log-mismatch", STATES.notOnLog.headline],
    ["anchor with another job", await run({ 1600: { payload: shaA, publicKey: alice.publicKey, intent: "0".repeat(96) } }), "fail", "intent-mismatch", STATES.notOnLog.headline],
    ["mirror has not shown it", await run({}), "pending", "not-shown", "The signature matches. The public test log has not shown sequence 1600 yet."],
  ];
  for (const [name, result, tone, cause, sentence] of cases) {
    assert.equal(result.tone, tone, name);
    assert.equal(result.cause, cause, name);
    assert.equal(result.sentence, sentence, name);
    assert.ok(result.fingerprints.length === 1, `${name}: fingerprint shown`);
  }
  const down = await evaluateEvidence({ raw: JSON.stringify(strip(receipt)), file: { sha384: shaA, text: "" }, lookup: async () => ({ ok: false, detail: "down" }) });
  assert.equal(down.tone, "pending");
  assert.equal(down.cause, "mirror-error");
  const unwritten = hubV2({ keys: alice, fileName: "a.pdf", bytes: fileA, claim: "Filed", signedAt: "2026-11-01T10:00:00.000Z" });
  const notWritten = await check(unwritten, mirror({}));
  assert.equal(notWritten.tone, "fail");
  assert.equal(notWritten.cause, "not-written");
  assert.equal(notWritten.sentence, STATES.notOnLog.headline, "a valid but unwritten receipt does not share the wrong-file wording");
  assert.equal(notWritten.rows.log, "Not written");
});

test("@2 receipt whose issuer signed a mismatched job is 'does not agree with itself'", async () => {
  const alice = keypair(15);
  const signedJob = job("Filed", shaB);
  const signature = bytesToHex(ml_dsa65.sign(enc.encode(canonicalJobText(signedJob)), alice.secretKey, { extraEntropy: false }));
  const unsigned = { schema: "qv-hub-receipt@2", desk: "counsel", fileName: "a.pdf", statement: "Filed", sha384: shaA, signedAt: "2026-11-01T10:00:00.000Z", signers: [{ role: "claimant", publicKey: alice.publicKeyHex, signature, job: signedJob }], logs: [{ network: "hedera-testnet", topicId: "0.0.11345042", status: "anchored", sequence: "1700" }] };
  const receiptSignature = bytesToHex(ml_dsa65.sign(enc.encode(hubReceiptV2Canonical(unsigned)), alice.secretKey, { extraEntropy: false }));
  const result = await evaluateEvidence({ raw: JSON.stringify({ ...unsigned, signers: [{ ...unsigned.signers[0], receiptSignature }] }), file: { sha384: shaA, text: "" }, lookup: mirror({ 1700: { payload: shaA, publicKey: alice.publicKey } }) });
  assert.equal(result.tone, "fail");
  assert.equal(result.cause, "signed-hash-mismatch");
  assert.equal(result.sentence, STATES.disagree.headline);
});

test("no non-pass verdict shows every row as Matches, and only @2 can pass", async () => {
  const alice = keypair(16);
  const v1 = hubV1({ keys: alice, fileName: "a.pdf", bytes: fileA, claim: "Filed", signedAt: "2026-11-01T10:00:00.000Z", sequence: "1800" });
  const v2 = hubV2({ keys: alice, fileName: "a.pdf", bytes: fileA, claim: "Filed", signedAt: "2026-11-01T10:00:00.000Z", sequence: "1800" });
  const mirrors = [
    mirror({ 1800: { payload: shaA, publicKey: alice.publicKey } }),
    mirror({ 1800: { payload: shaA, publicKey: alice.publicKey, noPk: true } }),
    mirror({ 1800: { payload: shaB, publicKey: alice.publicKey } }),
    mirror({}),
  ];
  for (const receipt of [v1, v2]) {
    for (const lookup of mirrors) {
      for (const bytes of [fileA, fileB]) {
        const result = await check(receipt, lookup, bytes);
        const all = Object.values(result.rows).every((row) => row === "Matches");
        if (result.tone !== "pass") assert.equal(all, false, `${receipt.schema} ${result.cause}: ${JSON.stringify(result.rows)}`);
        if (receipt.schema === "qv-hub-receipt@1") assert.notEqual(result.tone, "pass");
        assert.match(result.label, /^(Pass|Check needed|Waiting on the log|Did not pass)$/);
      }
    }
  }
});

// ---- legacy qv-existed@1 ----

test("legacy qv-existed@1 keeps its binding, shows the signer fingerprint and the no-identity warning", async () => {
  const alice = keypair(17);
  const fields = { fileName: "lab.pdf", sha384: shaA, claim: "filed before the grant", at: "2026-11-01T10:00:00.000Z" };
  const signature = bytesToHex(ml_dsa65.sign(enc.encode(existedCanonical(fields)), alice.secretKey, { extraEntropy: false }));
  const receipt = { schema: "qv-existed@1", file: fields.fileName, sha384: fields.sha384, claim: fields.claim, at: fields.at, publicKey: alice.publicKeyHex, signature };
  const ok = await evaluateEvidence({ raw: JSON.stringify(receipt), file: { sha384: shaA, text: "" } });
  assert.equal(ok.tone, "amber");
  assert.equal(ok.warning, "The key comes from the receipt itself and proves no identity.");
  assert.deepEqual(ok.fingerprints, [shortFingerprint(alice.publicKeyHex)]);
  for (const edit of [{ sha384: shaB }, { claim: "something else" }, { at: "2026-01-01T00:00:00.000Z" }]) {
    const bad = await evaluateEvidence({ raw: JSON.stringify({ ...receipt, ...edit }), file: { sha384: shaB, text: "" } });
    assert.equal(bad.tone, "fail", JSON.stringify(edit));
    assert.equal(bad.cause, "bad-signature");
  }
});

// ---- mirror row parsing and the key commitment ----

test("a replayed mirror row: seq 1320 has no pk and was not written by a desk account", () => {
  const message = Buffer.from(
    JSON.stringify({ v: "q-vitrn/anchor@1", alg: "ML-DSA-65", tool: "file_proof", circ: "job", payee: "0.0.11396212", gross: 0, fee: 0, net: 0, payload: "0".repeat(96), note: "desk-probe-from-payer" }),
  ).toString("base64");
  const hit = hubAnchorFromRow({ sequence_number: 1320, consensus_timestamp: "1795855252.201519538", message, payer_account_id: "0.0.11396212" }, {});
  assert.equal(hit.pk, "");
  assert.equal(hit.trusted, false);
  assert.equal(hit.writer, "0.0.11396212");
  const desk = hubAnchorFromRow({ sequence_number: 9, consensus_timestamp: "1795855252.2", message, payer_account_id: DESK }, {});
  assert.equal(desk.trusted, true);
});

test("the desk's key commitment is the topic write's commitmentOf(rosterDocument(publicKey))", () => {
  const constants = readFileSync(new URL("../qvitrn/constants.ts", import.meta.url), "utf8");
  const anchorTs = readFileSync(new URL("../qvitrn/anchor.ts", import.meta.url), "utf8");
  assert.match(constants, /export const ROSTER_SCHEMA = "q-vitrn\/roster@1";/);
  assert.match(anchorTs, /return `\$\{ROSTER_SCHEMA\}\\n\$\{sha384Hex\(publicKey\)\}`;/);
  assert.match(anchorTs, /return sha384Text\(document\);/);
  const k = keypair(18);
  assert.equal(rosterCommitment(k.publicKey), sha384Text(`q-vitrn/roster@1\n${sha384Bytes(k.publicKey)}`));
});
