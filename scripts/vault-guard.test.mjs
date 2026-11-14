import test from "node:test";
import assert from "node:assert/strict";
import { canonicalPayTx, hederaAtId, scanVaultNotes } from "../src/lib/qvitrn/vault-pay.mjs";
import { claimDecision, parseClaimMemo, vaultClaimMemo } from "../src/lib/qvitrn/vault-claim.mjs";
import { appendDecision } from "../src/lib/qvitrn/vault-ledger.mjs";
import { VAULT_CHUNK_BYTES, VAULT_DESK_COPY_MAX } from "../src/lib/qvitrn/vault-core.mjs";

const SHA = "ab".repeat(48);
const OTHER = "cd".repeat(48);

test("H2: the three spellings of one payment give one canonical id", () => {
  const forms = ["0.0.4307@1794643638.31", "0.0.4307@1794643638.000000031", "0.0.4307-1794643638-000000031", "0.0.4307-1794643638-31"];
  const canon = new Set(forms.map(canonicalPayTx));
  assert.deepEqual([...canon], ["0.0.4307@1794643638.000000031"]);
  assert.equal(hederaAtId("0.0.4307-1794643638-000000031"), "0.0.4307@1794643638.000000031");
  assert.equal(canonicalPayTx("0x" + "1".repeat(64)), "");
  assert.equal(canonicalPayTx("account"), "");
});

test("H2: a claim made under one spelling blocks every other spelling and the raw hash", () => {
  const payTx = canonicalPayTx("0.0.4307-1794643638-000000031");
  const claims = [parseClaimMemo(vaultClaimMemo(payTx, 31000, SHA), "0.0.900", 1)];
  for (const spelling of ["0.0.4307@1794643638.31", "0.0.4307-1794643638-31"]) {
    const d = claimDecision(claims, { payTx: canonicalPayTx(spelling), payHash: spelling, packSha: OTHER, bytes: 31000 });
    assert.equal(d.kind, "taken");
  }
  assert.deepEqual(claimDecision(claims, { payTx, payHash: "0x" + "9".repeat(64), packSha: SHA, bytes: 31000 }), { kind: "resume", fileId: "0.0.900" });
});

test("H1: a resume must declare the same size; a different size is a new claim on a used payment", () => {
  const payTx = "0.0.4307@1794643638.000000031";
  const claims = [parseClaimMemo(vaultClaimMemo(payTx, 4096, SHA), "0.0.900", 1)];
  assert.equal(claimDecision(claims, { payTx, payHash: "", packSha: SHA, bytes: 49152 }).kind, "taken");
});

test("H1: appends stop at the declared size, not at the cap", () => {
  const declared = 5000;
  assert.equal(appendDecision({ size: 0, offset: 0, chunkLength: VAULT_CHUNK_BYTES, max: declared }).ok, true);
  const past = appendDecision({ size: VAULT_CHUNK_BYTES, offset: VAULT_CHUNK_BYTES, chunkLength: VAULT_CHUNK_BYTES, max: declared });
  assert.equal(past.ok, false);
  assert.ok(VAULT_DESK_COPY_MAX > declared);
});

test("H3: 'account' fallback claims are per payment, never one shared key", () => {
  const a = parseClaimMemo(vaultClaimMemo("0.0.1@1.000000001", 31000, SHA), "0.0.901", 1);
  const claims = [a];
  assert.equal(claimDecision(claims, { payTx: "0.0.2@2.000000002", payHash: "account", packSha: OTHER, bytes: 31000 }).kind, "new");
  // a legacy 1a43d1e memo of the literal "account" must not capture every fallback user
  const legacy = [parseClaimMemo("qv-vault account", "0.0.902", 1)];
  assert.equal(claimDecision(legacy, { payTx: "0.0.2@2.000000002", payHash: "account", packSha: OTHER, bytes: 31000 }).kind, "new");
});

test("legacy 1a43d1e memo (raw hash only) counts as a full-cap claim with no package", () => {
  const c = parseClaimMemo("qv-vault 0xC9B4", "0.0.11453108", 1);
  assert.equal(c.legacy, true);
  assert.equal(c.pay, "0xc9b4");
  assert.equal(claimDecision([c], { payTx: "0.0.1@1.000000001", payHash: "0xc9b4", packSha: SHA, bytes: 31000 }).kind, "taken");
});

test("M2: after a complete scan, later notes are still found", async () => {
  const msg = (seq, pay) => ({ sequence_number: seq, message: Buffer.from(JSON.stringify({ v: "q-vitrn/vault@2", file: `0.0.${seq}`, pay })).toString("base64") });
  const topic = [msg(1, "p1"), msg(2, "p2")];
  const mirror = async (path) => {
    const gt = /sequencenumber=gt:(\d+)/.exec(path);
    if (gt) return { messages: topic.filter((m) => m.sequence_number > Number(gt[1])), links: { next: null } };
    return { messages: [...topic].reverse(), links: { next: null } };
  };
  const cache = new Map();
  assert.equal(await scanVaultNotes(mirror, "0.0.1", ["nope"], { cache }), null);
  assert.equal(cache.get("__complete"), true);
  topic.push(msg(3, "p3"));
  assert.equal(await scanVaultNotes(mirror, "0.0.1", ["p3"], { cache }), "0.0.3");
  assert.equal(await scanVaultNotes(mirror, "0.0.1", ["file:0.0.2"], { cache }), "0.0.2");
});

test("legacy claim resolved to its canonical id still blocks the raw hash and the tx id", () => {
  const c = { ...parseClaimMemo("qv-vault 0xc9b4", "0.0.11453108", 1), pay: "0.0.7314364@1794643633.426972160", raw: "0xc9b4" };
  assert.equal(claimDecision([c], { payTx: "0.0.7314364@1794643633.426972160", payHash: "account", packSha: SHA, bytes: 1000 }).kind, "taken");
  assert.equal(claimDecision([c], { payTx: "", payHash: "0xC9B4", packSha: SHA, bytes: 1000 }).kind, "taken");
});
