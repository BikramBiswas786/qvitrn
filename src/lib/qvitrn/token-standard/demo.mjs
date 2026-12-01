/**
 * Business walkthrough of the Q-VITRN token standard.
 *   node src/lib/qvitrn/token-standard/demo.mjs
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { createOfficer, publicKeysOf, signToken } from "./keys.mjs";
import { applyAsset, auditAsset, openAsset, publicAsset } from "./ledger.mjs";

const CHAIN = "midnight:preview";
const stamp = readFileSync(new URL("../../../../contracts/qvitrn-token.compiled", import.meta.url), "utf8");
const CONTRACT = stamp.split("\n").find((line) => line.startsWith("address: ")).slice("address: ".length).trim();
const NOW = 1_764_540_000;

function approval(officer, intent) {
  return { keyId: officer.keyId, signatures: signToken(intent, officer), publicKeys: publicKeysOf(officer) };
}

function intent(state, fields) {
  const from = fields.from_key_id;
  const nonceKey = fields.intent === "draw" ? fields.spender_key_id : from;
  return {
    standard: "qvitrn-token-1",
    version: 1,
    chain_id: state.chainId,
    contract: state.contract,
    asset_id: state.assetId,
    nonce: state.nonces[nonceKey] || 0,
    expires_at: NOW + 3600,
    created_at: NOW,
    previous_state_hash: state.stateHash,
    to_key_id: from,
    amount: "1",
    ...fields,
  };
}

export function runBusinesses() {
  const checks = [];
  const expect = (id, desk, check, ok, detail) => {
    checks.push({ id, desk, check, ok: Boolean(ok), ...detail });
    if (!ok) throw new Error(`${id} failed: ${check} ${detail?.reason || ""}`);
  };

  const officers = [createOfficer(), createOfficer(), createOfficer()];
  const supplier = createOfficer();
  const processor = createOfficer();
  let asset = openAsset({
    chainId: CHAIN,
    contract: CONTRACT,
    assetId: "QV-CREDIT",
    name: "Q-VITRN Credit",
    ticker: "QVCREDIT",
    decimals: 6,
    officerKeyIds: officers.map((officer) => officer.keyId),
    threshold: 2,
    commitment: "bank-credit-book",
  });

  const one = intent(asset, { intent: "issue", from_key_id: asset.treasury, amount: "1000000" });
  const alone = applyAsset(asset, one, [approval(officers[0], one)], NOW);
  expect("bank-01", "bank", "one officer cannot issue", alone.ok === false && alone.reason === "threshold", { reason: alone.reason });

  const issued = applyAsset(asset, one, [approval(officers[0], one), approval(officers[1], one)], NOW);
  expect("bank-02", "bank", "two officers issue the treasury", issued.ok && issued.state.supply === "1000000", { supply: issued.state?.supply });
  asset = issued.state;
  const events = [{ intent: one, approvals: [approval(officers[0], one), approval(officers[1], one)] }];

  const pay = intent(asset, { intent: "transfer", from_key_id: asset.treasury, to_key_id: supplier.keyId, amount: "40000" });
  const paid = applyAsset(asset, pay, [approval(officers[0], pay), approval(officers[2], pay)], NOW);
  expect("bank-03", "bank", "two officers pay a supplier", paid.ok && paid.state.balances[supplier.keyId] === "40000", {
    supplierBalance: paid.state?.balances[supplier.keyId],
  });
  asset = paid.state;
  events.push({ intent: pay, approvals: [approval(officers[0], pay), approval(officers[2], pay)] });

  const client = createOfficer();
  const onward = intent(asset, { intent: "transfer", from_key_id: supplier.keyId, to_key_id: client.keyId, amount: "15000" });
  const moved = applyAsset(asset, onward, [approval(supplier, onward)], NOW);
  expect("bank-04", "bank", "the supplier spends with one hybrid key", moved.ok && moved.state.balances[client.keyId] === "15000", {
    clientBalance: moved.state?.balances[client.keyId],
  });
  asset = moved.state;
  events.push({ intent: onward, approvals: [approval(supplier, onward)] });

  const probe = intent(asset, { intent: "transfer", from_key_id: supplier.keyId, to_key_id: client.keyId, amount: "1" });
  const signed = approval(supplier, probe);
  const held = asset.balances[supplier.keyId] === "25000" && asset.balances[client.keyId] === "15000";
  const mlOnly = applyAsset(asset, probe, [{
    keyId: signed.keyId,
    publicKeys: signed.publicKeys,
    signatures: { mlDsa: signed.signatures.mlDsa, ed25519: new Uint8Array(64) },
  }], NOW);
  expect("bank-09", "bank", "ML-DSA-65 alone cannot move a balance", mlOnly.ok === false && mlOnly.reason === "hybrid_signature" && mlOnly.state === null && held, {
    reason: mlOnly.reason,
  });
  const edOnly = applyAsset(asset, probe, [{
    keyId: signed.keyId,
    publicKeys: signed.publicKeys,
    signatures: { mlDsa: new Uint8Array(3309), ed25519: signed.signatures.ed25519 },
  }], NOW);
  expect("bank-10", "bank", "Ed25519 alone cannot move a balance", edOnly.ok === false && edOnly.reason === "hybrid_signature" && edOnly.state === null && held, {
    reason: edOnly.reason,
  });

  const grant = intent(asset, { intent: "approve", from_key_id: supplier.keyId, to_key_id: processor.keyId, amount: "5000" });
  const granted = applyAsset(asset, grant, [approval(supplier, grant)], NOW);
  asset = granted.state;
  const draw = intent(asset, {
    intent: "draw",
    from_key_id: supplier.keyId,
    spender_key_id: processor.keyId,
    to_key_id: processor.keyId,
    amount: "5000",
  });
  const drawn = applyAsset(asset, draw, [approval(processor, draw)], NOW);
  expect("bank-05", "bank", "a processor draws only the approved amount", drawn.ok && drawn.state.balances[processor.keyId] === "5000", {
    processorBalance: drawn.state?.balances[processor.keyId],
  });
  asset = drawn.state;
  events.push({ intent: grant, approvals: [approval(supplier, grant)] }, { intent: draw, approvals: [approval(processor, draw)] });

  const genesis = openAsset({
    chainId: CHAIN,
    contract: CONTRACT,
    assetId: "QV-CREDIT",
    name: "Q-VITRN Credit",
    ticker: "QVCREDIT",
    decimals: 6,
    officerKeyIds: officers.map((officer) => officer.keyId),
    threshold: 2,
    commitment: "bank-credit-book",
  });
  const replay = auditAsset(genesis, events);
  expect("bank-06", "bank", "another business replays the receipt", replay.ok && replay.state.stateHash === asset.stateHash && replay.state.supply === "1000000", {
    supply: replay.state?.supply,
  });
  const tampered = structuredClone(events);
  tampered[0].intent.amount = "2";
  const broken = auditAsset(genesis, tampered);
  expect("bank-07", "bank", "a changed amount fails the replay", broken.ok === false, { reason: broken.reason });

  const view = publicAsset(asset);
  expect("bank-08", "bank", "the public record has balances and no officer secret", view.supply === "1000000" && !JSON.stringify(view).includes("secret"), {
    treasuryBalance: view.balances[genesis.treasury],
    commitment: view.commitment,
  });

  return {
    standard: "qvitrn-token-1",
    contract: CONTRACT,
    chainVerifiesPqSignatures: false,
    checks: checks.length,
    passed: checks.filter((row) => row.ok).length,
    cases: checks,
    public: view,
  };
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const report = runBusinesses();
  mkdirSync(new URL("./evidence/", import.meta.url), { recursive: true });
  writeFileSync(new URL("./evidence/business.json", import.meta.url), `${JSON.stringify(report, null, 2)}\n`);
  process.stdout.write(`${report.passed}/${report.checks} business checks passed\n`);
}
