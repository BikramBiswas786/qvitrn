import assert from "node:assert/strict";
import test from "node:test";
import { createOfficer } from "./keys.mjs";
import { openAsset } from "./ledger.mjs";
import { runBusinesses } from "./demo.mjs";

test("a word phrase is not an asset id", () => {
  const officer = createOfficer();
  const phrase = Array.from({ length: 32 }, (_, index) => `word${index}`).join(" ");
  assert.throws(() => openAsset({
    chainId: "midnight:preview",
    contract: "671410eb82d1d8b5207972c0f8831dda380be6b61bb287d56ff93bd040d07006",
    assetId: phrase,
    officerKeyIds: [officer.keyId],
    threshold: 1,
  }), /not an asset id/);
});

test("bank desk, supplier, and auditor all pass", () => {
  const report = runBusinesses();
  assert.equal(report.passed, 8);
  assert.equal(report.checks, 8);
  assert.equal(report.standard, "qvitrn-token-1");
  assert.equal(report.chainVerifiesPqSignatures, false);
  assert.equal(report.public.supply, 1_000_000);
});
