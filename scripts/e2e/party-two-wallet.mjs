// Developer test: two brand-new wallets onboard from PQFaucet, then two-wallet bridge + royalty.
// Usage: node scripts/e2e/party-two-wallet.mjs BASE OUT.json
import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
const Q = "/workspace/qvitrn";
const require = createRequire(Q + "/package.json");
const { Wallet } = require("ethers");
const { ml_dsa65 } = require("@noble/post-quantum/ml-dsa.js");
const { onboardWallet, pqKeys, deskHeader, status } = await import(Q + "/scripts/e2e/onboard-client.mjs");
const { keccakHex, spendMessage } = await import(Q + "/src/lib/qvitrn/onboard-core.mjs");
const BASE = process.argv[2] ?? "http://localhost:8080";
const OUT = process.argv[3] ?? "/workspace/e2e/faucet/party.json";
const hex = (u) => Buffer.from(u).toString("hex");
const sha384 = (s) => createHash("sha384").update(s).digest("hex");
const enc = (s) => new TextEncoder().encode(s);
const keysFile = process.env.E2E_KEYS_FILE ?? "/workspace/secrets/e2e-fresh-keys.json"; // outside the repo
const saveKey = (name, w) => { const d = JSON.parse(readFileSync(keysFile, "utf8")); d[name] = { address: w.address, privateKey: w.privateKey }; writeFileSync(keysFile, JSON.stringify(d, null, 1), { mode: 0o600 }); };
const H = deskHeader();
const out = { base: BASE, at: new Date().toISOString(), steps: [] };
const log = (k, v) => { out.steps.push({ k, ...v }); console.log(k, JSON.stringify(v).slice(0, 400)); writeFileSync(OUT, JSON.stringify(out, null, 1)); };
async function post(path, body) { const r = await fetch(BASE + path, { method: "POST", headers: { "content-type": "application/json", ...H }, body: JSON.stringify(body), signal: AbortSignal.timeout(150000) }); const t = await r.text(); try { return { http: r.status, ...JSON.parse(t) }; } catch { return { http: r.status, ok: false, detail: t.slice(0, 200) }; } }
async function pay(w, k, service, request, amount) {
  const evm = w.address.toLowerCase();
  for (let i = 0; i < 6; i++) {
    const st = await status(BASE, evm);
    const nonce = (st.status?.gateNonce ?? 0) + 1;
    const rh = sha384(JSON.stringify(request));
    const sig = ml_dsa65.sign(enc(spendMessage({ evm, service, amount, nonce, request: rh })), k.secretKey);
    const r = await post("/api/onboard", { op: "spend", evm, service, amount, nonce, request: rh, publicKeyHex: hex(k.publicKey), signatureHex: hex(sig) });
    if (r.ok) return r;
    if (r.step !== "nonce" && r.step !== "busy" && r.step !== "net") throw new Error("pay: " + r.detail);
    await new Promise((x) => setTimeout(x, 2000));
  }
  throw new Error("pay: retries");
}
const sign = (k, msg) => ({ publicKeyHex: hex(k.publicKey), signatureHex: hex(ml_dsa65.sign(enc(msg), k.secretKey)) });

// Independent re-implementation of the canonical strings (src/lib/qvitrn/bridge-fraud.ts, royalty-gate.ts, party.ts).
const claimCanonical = (c) => ["q-vitrn/bridge-fraud@1", `chain=${c.chain}`, `height=${c.height}`, `blockHash=${c.blockHash}`, c.claimer, String(c.bondAmount), String(c.challengeWindowSec), c.nonce].join("\n");
const challengeCanonical = (ch) => ["q-vitrn/bridge-fraud-challenge@1", ch.claimHash, `conflict=${ch.conflictingBlockHash}`, ch.challenger, ch.nonce].join("\n");
const finalizeCanonical = (i) => ["q-vitrn/bridge-fraud-finalize@1", `claim=${i.claimSequence}`, `claimer=${i.claimer}`, `claimHash=${i.claimHash}`].join("\n");
const checkpointCanonical = (c) => ["q-vitrn/royalty-checkpoint@1", `epoch=${c.epoch}`, `epochRoot=${c.epochRoot}`, `priorSequence=${c.priorSequence ?? "none"}`, c.nonce].join("\n");
const paymentCanonical = (p) => ["q-vitrn/royalty-gate@1", p.checkpointHash, p.beneficiary, String(p.amount), p.tokenId, p.nonce].join("\n");
const collectCanonical = (i) => ["q-vitrn/royalty-collect@1", `offer=${i.offerSequence}`, `beneficiary=${i.beneficiary}`, `checkpoint=${i.checkpointHash}`].join("\n");
const rnd = (n) => hex(crypto.getRandomValues(new Uint8Array(n)));

// 1. Two brand-new wallets onboard from the faucet.
const parties = {};
// E2E_REUSE=labelA,labelB: wallets the faucet contract already set up (after the desk's 24-hour cap).
const reuseWallets = (process.env.E2E_REUSE ?? "").split(",").filter(Boolean).map((l) => JSON.parse(readFileSync(keysFile, "utf8"))[l]);
for (const name of ["A", "B"]) {
  const r0 = reuseWallets[name === "A" ? 0 : 1];
  const w = r0 ? new Wallet(r0.privateKey) : Wallet.createRandom();
  if (!r0) saveKey(`party${name}-${Date.now()}`, w);
  const k = r0 ? pqKeys(new Uint8Array(Buffer.from(r0.pqSeedHex, "hex"))) : pqKeys();
  const r = await onboardWallet(BASE, w, k, H);
  log(`onboard-${name}`, { evm: w.address, ok: r.ok, fundSource: r.fundSource, fundTx: r.fundTx, bindTx: r.bindTx, sequence: r.sequence, account: r.status?.accountId, credit: r.status?.credit, detail: r.detail });
  if (!r.ok) throw new Error("onboard failed");
  let st = r.status;
  for (let i = 0; i < 10 && !st?.accountId; i++) { await new Promise((x) => setTimeout(x, 3000)); st = (await status(BASE, w.address.toLowerCase())).status; }
  parties[name] = { w, k, evm: w.address.toLowerCase(), acct: st.accountId };
}
const { A, B } = parties;
// second claim from the faucet for A must be rejected (on chain "claimed" or already set up)
const again = await onboardWallet(BASE, A.w, A.k, H);
log("onboard-A-again", { ok: again.ok, already: again.already, detail: again.detail });

// 2. Bridge: A claims with a 1 QVUSD bond, A cannot challenge itself, B challenges and wins.
const claim = { v: "q-vitrn/bridge-fraud@1", chain: "ethereum-sepolia", height: 9_100_000 + Math.floor(Math.random() * 1000), blockHash: rnd(32), claimer: A.acct, bondAmount: 1, challengeWindowSec: 300, nonce: "bf" + rnd(4) };
const claimHash = sha384(claimCanonical(claim));
const bond = await pay(A.w, A.k, "bridge", { bridgeBond: claimHash }, 1);
log("bridge-bond-paid", { spendTx: bond.spendTx, side: bond.sequence, authHash: bond.authHash });
const c = await post("/api/bridge-fraud", { op: "party-claim", evm: A.evm, claim, bondAuthHash: bond.authHash, ...sign(A.k, claimCanonical(claim)) });
log("bridge-claim", { ok: c.ok, seq: c.topicSequence, tx: c.topicTx, detail: c.detail });
const reuse = await post("/api/bridge-fraud", { op: "party-claim", evm: A.evm, claim: { ...claim, nonce: claim.nonce + "x" }, bondAuthHash: bond.authHash, ...sign(A.k, claimCanonical({ ...claim, nonce: claim.nonce + "x" })) });
log("bridge-claim-reuse-payment", { ok: reuse.ok, http: reuse.http, detail: reuse.detail });
const mkCh = (who) => ({ v: "q-vitrn/bridge-fraud-challenge@1", claimHash, conflictingBlockHash: rnd(32), challenger: who.acct, nonce: "ch" + rnd(4) });
const self = mkCh(A);
const selfR = await post("/api/bridge-fraud", { op: "party-challenge", evm: A.evm, claimSequence: c.topicSequence, challenge: self, ...sign(A.k, challengeCanonical(self)) });
log("bridge-self-challenge", { ok: selfR.ok, http: selfR.http, detail: selfR.detail });
const wrongKey = mkCh(B);
const wrongR = await post("/api/bridge-fraud", { op: "party-challenge", evm: B.evm, claimSequence: c.topicSequence, challenge: wrongKey, ...sign(pqKeys(), challengeCanonical(wrongKey)) });
log("bridge-challenge-unbound-key", { ok: wrongR.ok, http: wrongR.http, detail: wrongR.detail });
const ch = mkCh(B);
const chR = await post("/api/bridge-fraud", { op: "party-challenge", evm: B.evm, claimSequence: c.topicSequence, challenge: ch, ...sign(B.k, challengeCanonical(ch)) });
log("bridge-challenge-B", { ok: chR.ok, seq: chR.topicSequence, tx: chR.topicTx, payoutTx: chR.payoutTx, detail: chR.detail });
const ch2 = mkCh(B);
const ch2R = await post("/api/bridge-fraud", { op: "party-challenge", evm: B.evm, claimSequence: c.topicSequence, challenge: ch2, ...sign(B.k, challengeCanonical(ch2)) });
log("bridge-challenge-B-twice", { ok: ch2R.ok, http: ch2R.http, detail: ch2R.detail });
const fin = await post("/api/bridge-fraud", { op: "party-finalize", evm: A.evm, claimSequence: c.topicSequence, ...sign(A.k, finalizeCanonical({ claimSequence: c.topicSequence, claimer: A.acct, claimHash })) });
log("bridge-finalize-after-challenge", { ok: fin.ok, http: fin.http, detail: fin.detail });

// 3. Royalty: A anchors a checkpoint, offers 1 QVUSD to B; A cannot collect; B collects once.
const cp = { v: "q-vitrn/royalty-checkpoint@1", epoch: 1, epochRoot: rnd(32), priorSequence: null, nonce: "cp" + rnd(4) };
const cpR = await post("/api/royalty-gate", { op: "party-checkpoint", evm: A.evm, checkpoint: cp, ...sign(A.k, checkpointCanonical(cp)) });
log("royalty-checkpoint", { ok: cpR.ok, seq: cpR.topicSequence, tx: cpR.topicTx, detail: cpR.detail });
const payment = { v: "q-vitrn/royalty-gate@1", checkpointHash: cpR.checkpointHash, beneficiary: B.acct, amount: 1, tokenId: "0.0.11345194", nonce: "ry" + rnd(4) };
const rp = await pay(A.w, A.k, "royalty", { royaltyOffer: payment.checkpointHash, beneficiary: payment.beneficiary, nonce: payment.nonce }, 1);
log("royalty-paid", { spendTx: rp.spendTx, side: rp.sequence });
const off = await post("/api/royalty-gate", { op: "party-offer", evm: A.evm, checkpointSequence: cpR.topicSequence, payment, beneficiaryEvm: B.evm, payAuthHash: rp.authHash, ...sign(A.k, paymentCanonical(payment)) });
log("royalty-offer", { ok: off.ok, seq: off.offerSequence, tx: off.topicTx, detail: off.detail });
const colA = await post("/api/royalty-gate", { op: "party-collect", evm: A.evm, offerSequence: off.offerSequence, ...sign(A.k, collectCanonical({ offerSequence: off.offerSequence, beneficiary: B.acct, checkpointHash: payment.checkpointHash })) });
log("royalty-collect-by-A", { ok: colA.ok, http: colA.http, detail: colA.detail });
const col = await post("/api/royalty-gate", { op: "party-collect", evm: B.evm, offerSequence: off.offerSequence, ...sign(B.k, collectCanonical({ offerSequence: off.offerSequence, beneficiary: B.acct, checkpointHash: payment.checkpointHash })) });
log("royalty-collect-B", { ok: col.ok, seq: col.topicSequence, tx: col.topicTx, payoutTx: col.payoutTx, detail: col.detail });
const col2 = await post("/api/royalty-gate", { op: "party-collect", evm: B.evm, offerSequence: off.offerSequence, ...sign(B.k, collectCanonical({ offerSequence: off.offerSequence, beneficiary: B.acct, checkpointHash: payment.checkpointHash })) });
log("royalty-collect-B-twice", { ok: col2.ok, http: col2.http, detail: col2.detail });
// 4. Balances
await new Promise((x) => setTimeout(x, 6000));
for (const [n, p] of Object.entries(parties)) {
  const t = await fetch(`https://testnet.mirrornode.hedera.com/api/v1/accounts/${p.acct}/tokens?token.id=0.0.11345194`).then((r) => r.json());
  log(`balance-${n}`, { account: p.acct, qvusd: t.tokens?.[0]?.balance });
}
// A reused wallet was set up by the faucet contract in an earlier run; it answers "already".
const fromFaucet = (k) => { const s = out.steps.find((x) => x.k === k); return s.fundSource === "faucet" || (reuseWallets.length > 0 && s.ok && /already set up/.test(s.detail ?? "")); };
const pass = [fromFaucet("onboard-A"), fromFaucet("onboard-B"), c.ok, !reuse.ok, !selfR.ok, !wrongR.ok, chR.ok, !ch2R.ok, !fin.ok, cpR.ok, off.ok, !colA.ok, col.ok, !col2.ok];
out.pass = pass.every(Boolean);
out.checks = pass;
writeFileSync(OUT, JSON.stringify(out, null, 1));
console.log("PASS", out.pass, pass.join(","));
process.exit(0);
