// Evidence desk regression tests (P0 item 1). The mirror is mocked: no network, no writes.
import assert from "node:assert/strict";
import test from "node:test";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { evaluateEvidence, canonicalJobText, sha384Bytes, sha384Text } from "./evidence.mjs";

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
          pk: row.publicKey ? pkCommitment(row.publicKey) : "",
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
  const lookup = mirror({ 1200: { payload: sha384Bytes(fileA), publicKey: alice.publicKey } });
  const result = await evaluateEvidence({ raw: JSON.stringify(receipt), file: { sha384: sha384Bytes(fileA), text: "" }, lookup });
  assert.equal(result.tone, "amber", `desk said "${result.sentence}" with rows ${JSON.stringify(result.rows)}`);
  assert.equal(
    result.sentence,
    "Older receipt format. The signature is valid, but it doesn't cover this file's fingerprint, so this check can't confirm the file. Re-issue it on the current desk.",
  );
});
