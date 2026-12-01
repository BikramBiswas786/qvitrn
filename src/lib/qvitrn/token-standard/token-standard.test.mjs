import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { createOfficer } from "./keys.mjs";
import { conformanceVector, hybridBalanceGate, openAsset } from "./ledger.mjs";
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

test("the public conformance vector fails closed", () => {
  const vector = conformanceVector();
  assert.equal(vector.bothAccepted, true);
  assert.equal(vector.supplyAfterBoth, "1");
  assert.equal(vector.mlDsaContextBytes, 14);
  assert.equal(vector.foreignEd25519Reason, "signer");
  assert.equal(vector.desk.oneOfficerReason, "threshold");
  assert.equal(vector.desk.badSignatureReason, "hybrid_signature");
  assert.equal(vector.desk.bothAccepted, true);
  assert.equal(vector.intents.transfer.ok, true);
  assert.equal(vector.intents.approve.ok, true);
  assert.equal(vector.intents.draw.ok, true);
  assert.equal(vector.intents.burn.ok, true);
  const reasons = Object.fromEntries(vector.rejections.map((row) => [row.id, row.reason]));
  for (const [id, reason] of [
    ["standard", "standard"],
    ["intent", "intent"],
    ["field", "field"],
    ["amount-number", "amount"],
    ["nonce-negative", "nonce"],
    ["nonce-current", "nonce"],
    ["expired", "expired"],
    ["binding", "binding"],
    ["state", "state"],
    ["signer", "signer"],
    ["officer", "officer"],
    ["duplicate", "duplicate"],
    ["threshold", "threshold"],
    ["hybrid_signature", "hybrid_signature"],
    ["owner", "owner"],
    ["balance", "balance"],
    ["recipient", "recipient"],
    ["allowance", "allowance"],
    ["spender", "spender"],
  ]) {
    assert.equal(reasons[id], reason, id);
  }
  assert.equal(vector.mlDsaOnlyAccepted, false);
  assert.equal(vector.ed25519OnlyAccepted, false);
  assert.equal(vector.mlDsaOnlyReason, "hybrid_signature");
  assert.equal(vector.ed25519OnlyReason, "hybrid_signature");
  assert.equal(vector.missingFieldReason, "field");
  assert.equal(vector.chainVerifiesMlDsa65, false);
  assert.equal(vector.publicKeys.mlDsa.length, 1952 * 2);
  assert.equal(vector.signatures.mlDsa.length, 3309 * 2);
  assert.equal(vector.signatures.ed25519.length, 128);
});

test("a balance moves only when both signatures verify", () => {
  const gate = hybridBalanceGate();
  assert.deepEqual(gate.requiresBoth, ["ML-DSA-65", "Ed25519"]);
  assert.equal(gate.bothAccepted, true);
  assert.equal(gate.foreignEd25519Accepted, false);
  assert.equal(gate.foreignEd25519Reason, "signer");
  assert.equal(gate.supplyAfterBoth, "1");
  assert.equal(gate.mlDsaOnlyAccepted, false);
  assert.equal(gate.ed25519OnlyAccepted, false);
  assert.equal(gate.mlDsaOnlyReason, "hybrid_signature");
  assert.equal(gate.ed25519OnlyReason, "hybrid_signature");
});

test("bank desk, supplier, and auditor all pass", () => {
  const report = runBusinesses();
  assert.equal(report.passed, 10);
  assert.equal(report.checks, 10);
  assert.equal(report.standard, "qvitrn-token-1");
  assert.equal(report.chainVerifiesPqSignatures, false);
  assert.equal(report.contract, CONTRACT);
  assert.equal(report.public.supply, "1000000");
  assert.equal(report.public.decimals, 6);
  assert.equal(report.public.ticker, "QVCREDIT");
  const refused = Object.fromEntries(report.cases.map((row) => [row.id, row]));
  assert.equal(refused["bank-09"].ok, true);
  assert.equal(refused["bank-09"].reason, "hybrid_signature");
  assert.equal(refused["bank-10"].ok, true);
  assert.equal(refused["bank-10"].reason, "hybrid_signature");
});
