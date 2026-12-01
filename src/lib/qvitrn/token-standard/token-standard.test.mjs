import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { createOfficer } from "./keys.mjs";
import { openAsset } from "./ledger.mjs";
import { registryRecord } from "./registry.mjs";
import { runBusinesses } from "./demo.mjs";

const stamp = readFileSync(new URL("../../../../contracts/qvitrn-token.compiled", import.meta.url), "utf8");
const CONTRACT = stamp.split("\n").find((line) => line.startsWith("address: ")).slice("address: ".length).trim();

test("a word phrase is not an asset id", () => {
  const officer = createOfficer();
  const phrase = Array.from({ length: 32 }, (_, index) => `word${index}`).join(" ");
  assert.throws(() => openAsset({
    chainId: "midnight:preview",
    contract: CONTRACT,
    assetId: phrase,
    name: "Phrase",
    ticker: "PHRASE",
    decimals: 0,
    officerKeyIds: [officer.keyId],
    threshold: 1,
  }), /not an asset id/);
});

test("registry identity is name, ticker, and decimals", () => {
  const officer = createOfficer();
  const asset = openAsset({
    chainId: "midnight:preview",
    contract: CONTRACT,
    assetId: "QV-CREDIT",
    name: "Q-VITRN Credit",
    ticker: "QVCREDIT",
    decimals: 6,
    officerKeyIds: [officer.keyId],
    threshold: 1,
  });
  const record = registryRecord(asset);
  assert.equal(record.name, "Q-VITRN Credit");
  assert.equal(record.ticker, "QVCREDIT");
  assert.equal(record.decimals, 6);
  assert.equal(record.circuitVerifies, "Ed25519");
  assert.equal(record.circuitDoesNotVerify, "ML-DSA-65");
  const source = readFileSync(new URL("../../../../contracts/qvitrn-token.compact", import.meta.url), "utf8");
  assert.match(source, /ed25519Verify<32>/);
  assert.match(source, /already registered/);
  assert.doesNotMatch(source, /ml_dsa|ML-DSA verify/i);
});

test("bank desk, supplier, and auditor all pass", () => {
  const report = runBusinesses();
  assert.equal(report.passed, 8);
  assert.equal(report.checks, 8);
  assert.equal(report.standard, "qvitrn-token-1");
  assert.equal(report.chainVerifiesPqSignatures, false);
  assert.equal(report.contract, CONTRACT);
  assert.equal(report.public.supply, 1_000_000);
  assert.equal(report.public.decimals, 6);
  assert.equal(report.public.ticker, "QVCREDIT");
});
