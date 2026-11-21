import assert from "node:assert/strict";
import test from "node:test";
import { COMMITMENT_SHA256 } from "./commitment.mjs";
import { epochPublicCheck, epochSeal } from "./epoch.mjs";
import { compactCommitDigest, fiveLayers, isEpochStatement } from "./layers.mjs";

test("the compact payload is the epoch statement, not the legacy sentence", () => {
  const { publicSeal } = epochSeal("developer binding");
  const check = epochPublicCheck(publicSeal);
  assert.equal(check.statementMatches, true);
  assert.equal(check.mlDsa65, true);
  assert.equal(check.slhDsaSha2_128s, true);
  const digest = compactCommitDigest(publicSeal);
  assert.equal(digest, publicSeal.statement);
  assert.equal(isEpochStatement(digest), true);
  assert.notEqual(digest, COMMITMENT_SHA256);
  const layers = fiveLayers(publicSeal, { address: "mn_addr_preview", amountRaw: "1000000", tx: "ab".repeat(32) });
  assert.equal(layers.compactCommits.digest, digest);
  assert.equal(layers.compactCommits.writtenToLegacyCell, false);
  assert.equal(layers.ledgerRecords.statementInsideExtrinsic, false);
  assert.equal(layers.browserSigns.mlDsa65, true);
  assert.equal(layers.legacySentenceDigest, COMMITMENT_SHA256);
});
