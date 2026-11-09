/**
 * Seal stress against a live desk: W fresh wallets onboard in parallel from the faucet contract,
 * then every wallet seals a batch in parallel, and every seal is checked with tools/verify.mjs
 * (mirror only). Then: replay of a used spend, replay of a finished payment, the same spend on
 * /api/onboard, parallel refunds of one payment (exactly one may pay), refund of a sealed payment,
 * sealing with a refunded payment, parallel payments from one wallet, and big batches (one call,
 * and forced over several calls). Fresh wallet keys go to KEYS_FILE outside the repo.
 *
 *   BASE=https://… W=22 OUT=/tmp/stress node scripts/e2e/seal-stress.mjs
 */
import { createRequire } from "node:module";
import { randomBytes } from "node:crypto";
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import * as S from "../seal/seal-core.mjs";
import { deskHeader, onboardWallet, pqKeys, refundSpend, spendOnce, status } from "./onboard-client.mjs";
import { postSeal, sealLikeBrowser } from "./seal-client.mjs";
const require = createRequire(new URL("../../package.json", import.meta.url));
const { Wallet } = require("ethers");

const BASE = process.env.BASE ?? "https://qvitrn.vercel.app";
const W = Number(process.env.W ?? 22);
const BIG = Number(process.env.BIG ?? 4096);
const OUT = process.env.OUT ?? "/tmp/seal-stress";
const KEYS_FILE = process.env.KEYS_FILE ?? "/workspace/secrets/e2e-fresh-keys.json";
const MIRROR = "https://testnet.mirrornode.hedera.com";
const VERIFY = new URL("../../tools/verify.mjs", import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const t0 = Date.now();
const log = (s) => console.log(`${((Date.now() - t0) / 1000).toFixed(1)}s ${s}`);
const H = deskHeader();
const out = { base: BASE, started: new Date().toISOString(), wallets: W, onboard: [], seals: [], checks: [], verify: [], fails: [] };
const fail = (what, detail) => {
  out.fails.push({ what, detail });
  log(`FAIL ${what}: ${detail}`);
};
const check = (name, ok, detail) => {
  out.checks.push({ name, ok, detail });
  log(`${ok ? "ok  " : "FAIL"} ${name}: ${detail}`);
  if (!ok) out.fails.push({ what: name, detail });
};

function saveKeys(entries) {
  const store = existsSync(KEYS_FILE) ? JSON.parse(readFileSync(KEYS_FILE, "utf8")) : {};
  for (const e of entries) store[e.label] = { address: e.wallet.address.toLowerCase(), privateKey: e.wallet.privateKey, pqSeedHex: e.seed.toString("hex") };
  writeFileSync(KEYS_FILE, JSON.stringify(store, null, 2), { mode: 0o600 });
}
function files(n, salt) {
  return [...Array(n)].map((_, i) => {
    const b = new Uint8Array(randomBytes(64 + ((i * 37 + salt) % 900)));
    return { length: b.length, leaf: S.fileLeaf(b) };
  });
}
function verifySeq(seq) {
  return new Promise((resolve) => {
    execFile("node", [VERIFY, MIRROR, String(seq)], { timeout: 180_000, maxBuffer: 64 << 20 }, (err, stdout, stderr) => {
      const text = String(stdout) + String(stderr);
      writeFileSync(join(OUT, `verify-${seq}.txt`), text);
      resolve({ seq: String(seq), exit: err ? (err.code ?? 1) : 0, pass: /^PASS /m.test(text), last: text.trim().split("\n").pop() });
    });
  });
}
async function pool(items, n, fn) {
  const res = [];
  let i = 0;
  await Promise.all([...Array(n)].map(async () => {
    while (i < items.length) {
      const k = i++;
      res[k] = await fn(items[k], k);
    }
  }));
  return res;
}
async function freshStatus(evm, want) {
  for (let i = 0; i < 20; i++) {
    const st = (await status(BASE, evm)).status ?? {};
    if (!want || want(st)) return st;
    await sleep(2000);
  }
  return (await status(BASE, evm)).status ?? {};
}

// 1. W fresh wallets onboard in parallel from the faucet contract.
const tag = Date.now();
const users = [...Array(W + 3)].map((_, i) => {
  const wallet = Wallet.createRandom();
  const seed = randomBytes(32);
  return { label: `seal-stress-${tag}-${i}`, wallet, seed, keys: pqKeys(new Uint8Array(seed)), evm: wallet.address.toLowerCase() };
});
saveKeys(users);
log(`onboarding ${users.length} fresh wallets in parallel`);
const ob = await Promise.all(users.map(async (u) => {
  const t = Date.now();
  const r = await onboardWallet(BASE, u.wallet, u.keys, H);
  return { evm: u.evm, ok: Boolean(r.ok), ms: Date.now() - t, http: r.http, fundSource: r.fundSource, fundDesk: r.fundDesk, faucet: r.faucet, fundTx: r.fundTx, sealKey: r.sealKey, detail: r.ok ? undefined : r.detail };
}));
out.onboard = ob;
const obOk = ob.filter((r) => r.ok).length;
check("parallel onboarding", obOk === users.length && ob.every((r) => !r.ok || r.fundSource === "faucet"), `${obOk}/${users.length} ok, from faucet ${[...new Set(ob.map((r) => r.faucet))].join(",")}, desks ${JSON.stringify(ob.reduce((m, r) => ((m[r.fundDesk] = (m[r.fundDesk] ?? 0) + 1), m), {}))}, max ${Math.max(...ob.map((r) => r.ms))} ms`);
for (const u of users) u.payer = (await freshStatus(u.evm, (st) => st.accountId && st.bound)).accountId;

// 2. W parallel seal batches from different wallets (5 files each).
const sealers = users.slice(0, W);
log(`sealing ${W} batches in parallel`);
const seals = await Promise.all(sealers.map(async (u, i) => {
  const r = await sealLikeBrowser(BASE, u.wallet, u.keys, u.payer, files(5, i), H);
  u.last = r;
  return { evm: u.evm, ok: r.ok, ms: r.ms, calls: r.calls.length, seq: r.result.sequence, material: r.result.material, announcement: r.result.announcement, restarts: r.result.restarts, timing: r.result.timing?.marks, detail: r.ok ? undefined : r.result.detail };
}));
out.seals.push(...seals.map((s) => ({ kind: "parallel-5", ...s })));
const sealOk = seals.filter((s) => s.ok).length;
const ms = seals.filter((s) => s.ok).map((s) => s.ms).sort((a, b) => a - b);
check("parallel seals", sealOk === W, `${sealOk}/${W} sealed; ms min ${ms[0]} median ${ms[Math.floor(ms.length / 2)]} max ${ms[ms.length - 1]}`);

// 3. Replays.
const u0 = sealers[0];
if (u0.last?.ok) {
  const before = await freshStatus(u0.evm);
  const again = await postSeal(BASE, { ...u0.last.body, spend: u0.last.spendBody }, H);
  check("replay the same spend on /api/seal", again.ok && again.already === true && again.sequence === u0.last.result.sequence, `http ${again.http} already=${again.already} seq ${again.sequence} ${again.ok ? "" : String(again.detail).slice(0, 120)}`);
  const again2 = await postSeal(BASE, { ...u0.last.body, payment: { authHash: u0.last.authHash } }, H);
  check("replay the finished payment", again2.ok && again2.already === true && again2.sequence === u0.last.result.sequence, `http ${again2.http} already=${again2.already} seq ${again2.sequence}`);
  const onb = await fetch(`${BASE}/api/onboard`, { method: "POST", headers: { "content-type": "application/json", ...H }, body: JSON.stringify({ op: "spend", ...u0.last.spendBody, service: "seal", amount: 1 }) }).then((r) => r.json());
  check("replay the same spend on /api/onboard", !onb.ok, `refused: ${String(onb.detail).slice(0, 100)}`);
  const otherBatch = files(3, 99);
  const entries = otherBatch.map((x) => S.entry(x.length, x.leaf));
  const root = S.toHex(S.merkleRoot(entries));
  const { ml_dsa65 } = require("@noble/post-quantum/ml-dsa.js");
  const otherSig = ml_dsa65.sign(S.signedMessage({ root, n: entries.length, bytes: otherBatch.reduce((t, x) => t + x.length, 0) }), u0.keys.secretKey);
  const swap = await postSeal(BASE, { ...u0.last.body, leaves: otherBatch.map((x) => ({ length: x.length, leaf: S.toHex(x.leaf) })), root, signatureHex: Buffer.from(otherSig).toString("hex"), payment: { authHash: u0.last.authHash } }, H);
  check("reuse a payment for a different batch", !swap.ok, `http ${swap.http}: ${String(swap.detail).slice(0, 100)}`);
  const ref = await refundSpend(BASE, u0.wallet, u0.last.authHash, "stress: refund a sealed payment", H);
  check("refund a sealed payment", !ref.ok, `http ${ref.http}: ${String(ref.detail).slice(0, 100)}`);
  await sleep(4000);
  const after = await freshStatus(u0.evm);
  check("replays charged nothing", after.gateNonce === before.gateNonce && after.credit === before.credit, `nonce ${before.gateNonce}->${after.gateNonce}, credit ${before.credit}->${after.credit}`);
}

// 4. Refund once: one payment, five parallel refunds; then sealing with the refunded payment.
{
  const u = users[W];
  const batch = files(4, 7);
  const entries = batch.map((x) => S.entry(x.length, x.leaf));
  const root = S.toHex(S.merkleRoot(entries));
  const n = entries.length;
  const bytes = batch.reduce((t, x) => t + x.length, 0);
  const { ml_dsa65 } = require("@noble/post-quantum/ml-dsa.js");
  const key = S.keyId(u.keys.publicKey);
  const sig = ml_dsa65.sign(S.signedMessage({ root, n, bytes }), u.keys.secretKey);
  const { sealRequest, sealRequestHash } = await import("./seal-client.mjs");
  const requestHash = sealRequestHash(sealRequest({ payer: u.payer, n, bytes, root, key }));
  const before = await freshStatus(u.evm);
  // Pay through /api/onboard exactly as the desk would for this batch, then ask for refunds.
  const paid = await spendOnce(BASE, u.wallet, u.keys, "seal", null, H, { nonce: (before.gateNonce ?? 0) + 1, requestHashOverride: requestHash });
  if (!paid.ok) fail("refund-once payment", paid.detail);
  else {
    await sleep(3000);
    const mid = await freshStatus(u.evm, (st) => st.credit === before.credit - 1);
    const refunds = await Promise.all([...Array(5)].map(() => refundSpend(BASE, u.wallet, paid.authHash, "stress: refund once", H)));
    const fresh = refunds.filter((r) => r.ok && !r.already).length;
    out.refunds = refunds.map((r) => ({ ok: r.ok, already: r.already, http: r.http, refundSource: r.refundSource, refundDesk: r.refundDesk, refundSequence: r.refundSequence, detail: String(r.detail).slice(0, 120) }));
    // Busy answers are retried like the browser does, until every caller sees the single outcome.
    for (let i = 0; i < 10 && out.refunds.some((r) => !r.ok); i++) {
      await sleep(5000);
      const r = await refundSpend(BASE, u.wallet, paid.authHash, "stress: refund once (retry)", H);
      out.refunds.push({ ok: r.ok, already: r.already, http: r.http, refundSequence: r.refundSequence, detail: String(r.detail).slice(0, 120), retry: true });
      if (r.ok) break;
    }
    const allFresh = out.refunds.filter((r) => r.ok && !r.already).length;
    await sleep(4000);
    const after = await freshStatus(u.evm, (st) => st.credit === mid.credit + 1);
    check("refund once under 5 parallel calls", allFresh === 1 && after.credit === mid.credit + 1, `${allFresh} refund paid (first wave ${fresh}), credit ${before.credit}->${mid.credit}->${after.credit}, source ${out.refunds.find((r) => r.ok && !r.already)?.refundSource ?? "?"}`);
    const body = { op: "seal", payer: u.payer, leaves: batch.map((x) => ({ length: x.length, leaf: S.toHex(x.leaf) })), root, publicKeyHex: Buffer.from(u.keys.publicKey).toString("hex"), signatureHex: Buffer.from(sig).toString("hex"), payment: { authHash: paid.authHash } };
    const s = await postSeal(BASE, body, H);
    check("seal with a refunded payment", !s.ok, `http ${s.http}: ${String(s.detail).slice(0, 100)}`);
  }
}

// 5. Parallel payments from one wallet: three different batches at once.
{
  const u = users[W + 1];
  const before = await freshStatus(u.evm);
  const rs = await Promise.all([0, 1, 2].map((k) => sealLikeBrowser(BASE, u.wallet, u.keys, u.payer, files(3 + k, 50 + k), H)));
  out.seals.push(...rs.map((r) => ({ kind: "same-wallet-parallel", evm: u.evm, ok: r.ok, ms: r.ms, calls: r.calls.length, seq: r.result.sequence, detail: r.ok ? undefined : r.result.detail })));
  await sleep(4000);
  const after = await freshStatus(u.evm, (st) => st.gateNonce >= (before.gateNonce ?? 0) + 3);
  check("three parallel payments from one wallet", rs.every((r) => r.ok) && after.gateNonce === before.gateNonce + 3 && after.credit === before.credit - 3, `${rs.filter((r) => r.ok).length}/3 sealed, nonce ${before.gateNonce}->${after.gateNonce}, credit ${before.credit}->${after.credit}, attempts ${rs.map((r) => r.calls.length).join(",")}`);
}

// 6. Big batches: BIG files in the normal flow, and 1200 files forced over several calls.
{
  const u = users[W + 2];
  const big = await sealLikeBrowser(BASE, u.wallet, u.keys, u.payer, files(BIG, 3), H);
  out.seals.push({ kind: `big-${BIG}`, evm: u.evm, ok: big.ok, ms: big.ms, calls: big.calls.length, seq: big.result.sequence, material: big.result.material, callLog: big.calls, timing: big.result.timing?.marks, detail: big.ok ? undefined : big.result.detail });
  check(`big batch ${BIG} files`, big.ok, `${big.ok ? `#${big.result.sequence}, witness #${big.result.material.first}..#${big.result.material.last}` : big.result.detail}, ${big.ms} ms over ${big.calls.length} call(s)`);
  const multi = await sealLikeBrowser(BASE, u.wallet, u.keys, u.payer, files(1200, 4), { ...H, "x-qvitrn-seal-budget": "0" });
  out.seals.push({ kind: "multi-call-1200", evm: u.evm, ok: multi.ok, ms: multi.ms, calls: multi.calls.length, seq: multi.result.sequence, material: multi.result.material, callLog: multi.calls, detail: multi.ok ? undefined : multi.result.detail });
  check("1200 files written over several requests", multi.ok && multi.calls.length > 1, `${multi.ok ? `#${multi.result.sequence}` : multi.result.detail}, ${multi.calls.length} calls, ${multi.ms} ms`);
}

// 7. Every seal through tools/verify.mjs (mirror only).
await sleep(6000);
const seqs = out.seals.filter((s) => s.ok).map((s) => s.seq);
log(`verifying ${seqs.length} seals with tools/verify.mjs`);
out.verify = await pool(seqs, 4, verifySeq);
const vOk = out.verify.filter((v) => v.pass && v.exit === 0).length;
check("tools/verify.mjs on every seal", vOk === seqs.length, `${vOk}/${seqs.length} PASS`);

out.finished = new Date().toISOString();
out.seconds = Math.round((Date.now() - t0) / 1000);
writeFileSync(join(OUT, "stress.json"), JSON.stringify(out, null, 2));
log(`RESULT ${out.fails.length ? "FAIL" : "PASS"}: ${out.checks.filter((c) => c.ok).length}/${out.checks.length} checks, ${out.fails.length} failures`);
process.exit(out.fails.length ? 1 : 0);
