// @ts-nocheck
import assert from "node:assert/strict";
import test from "node:test";
import { createDesk, unlockDesk, writeDesk } from "./gate.mjs";
import { approveReview, rememberEvidence } from "./lead.mjs";

function memory() {
  const map = new Map();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => map.set(key, value),
    dump: () => [...map.values()].join("\n"),
  };
}

test("a repository desk stays sealed from another repository and a wrong passphrase", async () => {
  const storage = memory();
  const created = await createDesk(storage, "Ada/Ledger", "correct horse battery", "hedera");
  assert.equal(created.ok, true);
  assert.equal(created.deskId, "ada/ledger");
  assert.equal(created.box.reviews[0].repository, "ada/ledger");
  const wrong = await unlockDesk(storage, "ada/ledger", "correct horse batterx", "hedera");
  assert.equal(wrong.ok, false);
  const other = await unlockDesk(storage, "ada/other", "correct horse battery", "hedera");
  assert.equal(other.ok, false);
  assert.equal(other.missing, true);
  const opened = await unlockDesk(storage, "ada/ledger", "correct horse battery", "hedera");
  assert.equal(opened.ok, true);
  assert.equal(opened.box.archive.length, 0);
  const filed = rememberEvidence(opened.box, {
    decision: "HELD",
    owner: "ada",
    repository: "ledger",
    pullRequestNumber: 7,
    headCommitSha: "abc123",
    patchDigest: "sha384:" + "ab".repeat(48),
    explanation: "Workflow held.",
    files: [{ path: ".github/workflows/ci.yml", patch: "SECRET-PATCH-TEXT" }],
    reasonCodes: ["WORKFLOW"],
  });
  assert.equal(filed.ok, true);
  const approved = approveReview(opened.box, opened.box.reviews.find((row) => row.ref === "#43").id, opened.deskId);
  assert.equal(approved.ok, true);
  const saved = await writeDesk(storage, opened.deskId, opened.key, opened.box, "hedera");
  assert.equal(saved.ok, true);
  const again = await unlockDesk(storage, "ada/ledger", "correct horse battery", "hedera");
  assert.equal(again.box.archive.length, 1);
  assert.equal(again.box.reviews.some((row) => row.ref === "#7"), true);
  const dumped = storage.dump();
  assert.equal(dumped.includes("SECRET-PATCH-TEXT"), false);
  assert.equal(dumped.includes("correct horse"), false);
});
