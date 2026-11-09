/**
 * Stress the contract faucet: N brand-new wallets set up in parallel through /api/onboard, then
 *  - every wallet's setup must be funded by PQFaucet (a CONTRACTCALL to the faucet, faucet pays 2.5 HBAR),
 *  - a second setup of each wallet must send nothing ("already"),
 *  - a direct second claim on chain must revert with "claimed" (dry run from the desk address),
 *  - 5 parallel setups of one more new wallet must produce exactly one claim,
 *  - the faucet's totalClaims must rise by exactly N + 1.
 *   HEDERA_OPERATOR_KEY=... node scripts/e2e/stress-faucet.mjs <base> <out.json> [N]
 */
import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
import { onboardWallet, pqKeys, deskHeader } from "./onboard-client.mjs";
import { faucetClaimCalldata, FAUCET_EVM, FAUCET_ID, keccakHex, SELECTORS } from "../../src/lib/qvitrn/onboard-core.mjs";
const require = createRequire(new URL("../../package.json", import.meta.url));
const { Wallet } = require("ethers");
const BASE = process.argv[2] ?? "https://qvitrn.vercel.app";
const OUT = process.argv[3] ?? "/workspace/e2e/stress-faucet.json";
const N = Number(process.argv[4] ?? 20);
const MIRROR = "https://testnet.mirrornode.hedera.com/api/v1";
const keysFile = process.env.E2E_KEYS_FILE ?? "/workspace/secrets/e2e-fresh-keys.json"; // outside the repo
const store = JSON.parse(readFileSync(keysFile, "utf8"));
const mk = (t) => { const w = Wallet.createRandom(); store[`stress-faucet-${t}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`] = { address: w.address, privateKey: w.privateKey }; writeFileSync(keysFile, JSON.stringify(store, null, 1), { mode: 0o600 }); return w; };
const H = deskHeader();
const R = { base: BASE, at: new Date().toISOString(), faucet: FAUCET_ID, tests: {} };
const save = () => writeFileSync(OUT, JSON.stringify(R, null, 1));
const call = async (data, from = "0x620b69e63699edf397146d1306e38fc9f289f981") => (await fetch("https://testnet.hashio.io/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_call", params: [{ from, to: FAUCET_EVM, data, gas: "0x1e8480" }, "latest"] }) }).then((r) => r.json()));
const totalClaims = async () => Number(BigInt((await call("0x" + SELECTORS.faucetTotalClaims)).result));
const revertText = (e) => { const h = (e?.data ?? "").replace(/^0x/, ""); if (!h.startsWith("08c379a0")) return e?.message ?? ""; const len = parseInt(h.slice(72, 136), 16); return Buffer.from(h.slice(136, 136 + len * 2), "hex").toString(); };
const faucetBal = async () => { const a = await fetch(`${MIRROR}/accounts/${FAUCET_ID}?transactions=false`).then((r) => r.json()); return { hbar: a.balance.balance / 1e8, qvusd: a.balance.tokens.find((t) => t.token_id === "0.0.11345194")?.balance }; };
const opBal = async () => (await fetch(`${MIRROR}/accounts/0.0.10015230?transactions=false`).then((r) => r.json())).balance.balance / 1e8;

const before = { claims: await totalClaims(), faucet: await faucetBal(), operatorHbar: await opBal() };
R.before = before; save(); console.log("before", JSON.stringify(before));
const ws = Array.from({ length: N }, () => ({ w: mk("par"), k: pqKeys() }));
const t0 = Date.now();
const res = await Promise.all(ws.map(async ({ w, k }) => { let r = null, tries = 0; for (; tries < 4; tries++) { r = await onboardWallet(BASE, w, k, H); if (r.ok || !["net", "nonce"].includes(r.step)) break; await new Promise((z) => setTimeout(z, 2000)); } return { evm: w.address.toLowerCase(), ok: r.ok, tries: tries + 1, fundSource: r.fundSource, fundTx: r.fundTx, bindTx: r.bindTx, seq: r.sequence, account: r.status?.accountId, credit: r.status?.credit, detail: String(r.detail ?? "").slice(0, 160) }; }));
R.tests.S1_parallel_onboard = { total: N, ok: res.filter((r) => r.ok).length, faucetFunded: res.filter((r) => r.fundSource === "faucet").length, wallMs: Date.now() - t0, results: res }; save();
console.log("S1", R.tests.S1_parallel_onboard.ok, "/", N, "faucet", R.tests.S1_parallel_onboard.faucetFunded);
await new Promise((z) => setTimeout(z, 8000));
// mirror proof: each fundTx is a contract call whose HBAR leaves the faucet
const proofs = await Promise.all(res.filter((r) => r.fundTx).map(async (r) => { const id = r.fundTx.replace("@", "-").replace(/\.(\d+)$/, "-$1"); const t = await fetch(`${MIRROR}/transactions/${id}`).then((x) => x.json()).catch(() => null); const tx = t?.transactions?.[0]; const fromFaucet = tx?.transfers?.find((x) => x.account === FAUCET_ID)?.amount ?? 0; return { fundTx: r.fundTx, name: tx?.name, result: tx?.result, faucetTinybars: fromFaucet, entity: tx?.entity_id }; }));
R.tests.S1b_mirror_funded_by_faucet = { checked: proofs.length, contractCalls: proofs.filter((p) => p.name === "CONTRACTCALL" && p.entity === FAUCET_ID && p.result === "SUCCESS" && p.faucetTinybars < 0).length, operatorTransfers: proofs.filter((p) => p.name === "CRYPTOTRANSFER").length, proofs }; save();
console.log("S1b", JSON.stringify({ ...R.tests.S1b_mirror_funded_by_faucet, proofs: undefined }));
const again = await Promise.all(ws.map(async ({ w, k }) => { const r = await onboardWallet(BASE, w, k, H); return { ok: r.ok, already: r.already, fundTx: r.fundTx ?? null }; }));
R.tests.S2_second_setup_each = { total: N, already: again.filter((r) => r.ok && r.already).length, sentAgain: again.filter((r) => r.fundTx).length }; save();
console.log("S2", JSON.stringify(R.tests.S2_second_setup_each));
const chain = await Promise.all(res.filter((r) => r.ok).map(async (r) => { const j = await call(faucetClaimCalldata(r.evm, "11".repeat(32))); return j.error ? revertText(j.error) : "NOT REVERTED"; }));
R.tests.S3_direct_second_claim_on_chain = { total: chain.length, revertedClaimed: chain.filter((x) => x === "claimed").length, other: chain.filter((x) => x !== "claimed") }; save();
console.log("S3", JSON.stringify(R.tests.S3_direct_second_claim_on_chain));
const one = { w: mk("dbl"), k: pqKeys() };
const five = await Promise.all(Array.from({ length: 5 }, () => onboardWallet(BASE, one.w, one.k, H)));
await new Promise((z) => setTimeout(z, 15000));
const five2 = await onboardWallet(BASE, one.w, one.k, H);
R.tests.S4_five_parallel_setups_one_wallet = { fundTxs: [...new Set(five.map((r) => r.fundTx).filter(Boolean))], results: five.map((r) => ({ ok: r.ok, http: r.http, already: r.already, detail: String(r.detail ?? "").slice(0, 120) })), afterwards: { ok: five2.ok, already: five2.already } }; save();
console.log("S4", JSON.stringify(R.tests.S4_five_parallel_setups_one_wallet).slice(0, 600));
await new Promise((z) => setTimeout(z, 6000));
const after = { claims: await totalClaims(), faucet: await faucetBal(), operatorHbar: await opBal() };
R.after = after;
R.tests.S5_claim_count = { expected: res.filter((r) => r.ok).length + (R.tests.S4_five_parallel_setups_one_wallet.fundTxs.length ? 1 : 0), delta: after.claims - before.claims, operatorHbarDelta: +(after.operatorHbar - before.operatorHbar).toFixed(4), faucetHbarDelta: +(after.faucet.hbar - before.faucet.hbar).toFixed(4), faucetQvusdDelta: after.faucet.qvusd - before.faucet.qvusd };
R.pass = R.tests.S1_parallel_onboard.ok === N && R.tests.S1b_mirror_funded_by_faucet.contractCalls === N && R.tests.S2_second_setup_each.sentAgain === 0 && R.tests.S3_direct_second_claim_on_chain.revertedClaimed === N && R.tests.S4_five_parallel_setups_one_wallet.fundTxs.length === 1 && R.tests.S5_claim_count.delta === R.tests.S5_claim_count.expected;
save();
console.log("S5", JSON.stringify(R.tests.S5_claim_count), "PASS", R.pass);
process.exit(0);
