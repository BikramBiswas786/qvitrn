import test from "node:test";
import assert from "node:assert/strict";
import { batchRoot, deskIdForArchive, makeArchiveRecord, readArchive, rememberArchive } from "./archive.mjs";
import { verifyCat5 } from "../models/models.mjs";

const evidence = {
  owner: "ada",
  repository: "ledger",
  visibility: "private",
  pullRequestNumber: 4,
  baseCommitSha: "a".repeat(40),
  headCommitSha: "b".repeat(40),
  patchDigest: "sha384:" + "ab".repeat(48),
  decision: "DENIED",
  reasonCodes: ["SECRET_PATH_PROHIBITED"],
  policyId: "private-policy",
  policyVersion: "private-policy-v1",
  createdAt: "2026-11-15T00:00:00.000Z",
  files: [{ path: "secrets/deploy.pem", patch: "-----BEGIN PRIVATE KEY-----\nnope" }],
};

test("archive record is per desk, signed, and carries no patch text", () => {
  const ada = makeArchiveRecord(evidence, deskIdForArchive("ada", "ada", "ledger"));
  const text = JSON.stringify(ada);
  assert.equal(ada.deskId, "hedera:github:ada");
  assert.equal(ada.quantum.zeroKnowledge, false);
  assert.equal(ada.quantum.category, 5);
  assert.ok(ada.quantum.algorithms.includes("ML-DSA-87 (FIPS 204)"));
  assert.equal(ada.quantum.ok, true);
  assert.equal(verifyCat5(ada.cat5, ada.trust, ada.subject).ok, true);
  assert.equal(text.includes("BEGIN"), false);
  assert.equal(text.includes("nope"), false);
  assert.deepEqual(ada.subject.paths, ["secrets/deploy.pem"]);
});

test("one account cannot read another's archive", () => {
  const buckets = new Map();
  const ada = makeArchiveRecord(evidence, "github:ada");
  const mina = makeArchiveRecord({ ...evidence, repository: "other", patchDigest: "sha384:" + "cd".repeat(48) }, "github:mina");
  rememberArchive(buckets, ada);
  rememberArchive(buckets, mina);
  assert.equal(readArchive(buckets, "github:ada").length, 1);
  assert.equal(readArchive(buckets, "github:mina")[0].subject.repository, "ada/other");
  assert.equal(readArchive(buckets, "github:ada")[0].id === readArchive(buckets, "github:mina")[0].id, false);
});

test("a day of commits folds into one root without dropping the records", () => {
  const ids = Array.from({ length: 100 }, (_, i) => `sha384:${i.toString(16).padStart(4, "0")}`);
  const root = batchRoot(ids);
  assert.match(root, /^sha384:[0-9a-f]{96}$/);
  assert.notEqual(batchRoot(ids), batchRoot(ids.slice(0, 99)));
  assert.equal(ids.length, 100);
});
