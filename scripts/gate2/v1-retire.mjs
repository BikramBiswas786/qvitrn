// Retire PQSpendGate v1 credit after the v2 migration. No keys are printed or written.
// Phase A: wallets whose keys this desk does not hold -> desk spends their v1 credit to the v1 treasury (operator) in <=5 chunks.
// Phase B: desk-held E2E wallets -> top up HBAR if needed, each withdraws its whole v1 credit, then returns the QVUSD to PQFaucet2.
import { createRequire } from "node:module";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
const require = createRequire("/workspace/qvitrn/package.json");
const sdk = require("@hiero-ledger/sdk");
const { Wallet, keccak256, toUtf8Bytes } = require("ethers");
const { spendCalldata, withdrawCalldata, gateReadCalldata } = await import("/workspace/qvitrn/src/lib/qvitrn/onboard-core.mjs");
const V1 = { id: "0.0.11380194", evm: "0x2fe108246ebff690629837415473e39294914e61" };
const FAUCET2 = "0.0.11383404", TOKEN = "0.0.11345194", OP = "0.0.10015230";
const raw = process.env.HEDERA_TESTNET_PRIVATE_KEY.replace(/^0x/, ""); const opKey = sdk.PrivateKey.fromStringECDSA(raw.length > 64 ? raw.slice(-64) : raw);
const op = sdk.Client.forTestnet().setOperator(OP, opKey);
const rpc = async (data, from = "0x620b69e63699edf397146d1306e38fc9f289f981") => { for (let t = 0; t < 5; t++) { try { const j = await (await fetch("https://testnet.hashio.io/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_call", params: [{ from, to: V1.evm, data }, "latest"] }) })).json(); if (j.result) return j.result; if (j.error) return { error: j.error.message }; } catch {} await new Promise(r => setTimeout(r, 1000)); } return null; };
const read = async (name, u) => { const r = await rpc(gateReadCalldata(name, u)); return typeof r === "string" ? Number(BigInt(r)) : null; };
const keys = new Map(); const fresh = readFileSync("/workspace/secrets/e2e-fresh-keys.json", "utf8");
for (const m of fresh.matchAll(/[0-9a-fA-F]{64,}/g)) { try { const k = m[0].slice(-64); keys.set(new Wallet("0x" + k).address.toLowerCase(), k); } catch {} }
const bal = JSON.parse(readFileSync("balances.json", "utf8"));
const LOG = "retire-log.json"; const log = existsSync(LOG) ? JSON.parse(readFileSync(LOG, "utf8")) : { started: new Date().toISOString(), a: [], topup: [], b: [] };
const save = () => writeFileSync(LOG, JSON.stringify(log, null, 1));
const exec = async (client, build) => { const tx = await build().execute(client); const rc = await tx.getReceipt(client).catch(e => ({ status: { toString: () => String(e.status ?? e.message).slice(0, 80) } })); return { tx: tx.transactionId.toString(), status: rc.status.toString() }; };
const pool = async (items, n, fn) => { let i = 0; await Promise.all([...Array(n)].map(async () => { while (i < items.length) await fn(items[i++]); })); };
const phase = process.argv[2];

if (phase === "A") {
  const outside = bal.filter(r => !keys.has(r.user));
  await pool(outside, 4, async (r) => {
    let credit = await read("creditOf", r.user), nonce = await read("nonceOf", r.user);
    for (let guard = 0; guard < 20 && credit; guard++) {
      const amount = Math.min(5, credit), n = nonce + 1;
      const authHash = keccak256(toUtf8Bytes(`q-vitrn/v1-retire@1\n${r.user}\n${n}`)).slice(2);
      const data = spendCalldata({ user: r.user, amount, service: "v1-retire", authHash, nonce: n });
      const res = await exec(op, () => new sdk.ContractExecuteTransaction().setContractId(V1.id).setGas(n === 1 ? 180_000 : 120_000).setFunctionParameters(Buffer.from(data.slice(2), "hex")).setTransactionMemo("qvitrn/v1-retire@1"));
      log.a.push({ user: r.user, account: r.account, amount, nonce: n, ...res }); save();
      console.log("A", r.user.slice(0, 10), amount, n, res.status);
      if (res.status === "SUCCESS") { credit -= amount; nonce = n; }
      else { await new Promise(r => setTimeout(r, 6000)); credit = await read("creditOf", r.user); nonce = await read("nonceOf", r.user); }
    }
  });
}

if (phase === "topup") {
  const need = bal.filter(r => keys.has(r.user) && r.hbar < 0.12 && !log.topup.some(t => t.accounts.includes(r.account)));
  for (let i = 0; i < need.length; i += 9) {
    const grp = need.slice(i, i + 9); const amt = 0.15;
    const res = await exec(op, () => { const t = new sdk.TransferTransaction().setTransactionMemo("qvitrn/v1-retire topup"); for (const g of grp) t.addHbarTransfer(g.account, sdk.Hbar.fromTinybars(15_000_000)); t.addHbarTransfer(OP, sdk.Hbar.fromTinybars(-15_000_000 * grp.length)); return t; });
    log.topup.push({ accounts: grp.map(g => g.account), hbarEach: amt, ...res }); save(); console.log("topup", grp.length, res.status, res.tx);
  }
}

if (phase === "B") {
  const held = bal.filter(r => keys.has(r.user));
  await pool(held, 6, async (r) => {
    const k = sdk.PrivateKey.fromStringECDSA(keys.get(r.user));
    const c = sdk.Client.forTestnet().setOperator(r.account, k);
    try {
      const credit = await read("creditOf", r.user);
      if (!credit) { log.b.push({ user: r.user, skipped: "v1 credit 0", credit }); save(); return; }
      const w = await exec(c, () => new sdk.ContractExecuteTransaction().setContractId(V1.id).setGas(70_000).setFunctionParameters(Buffer.from(withdrawCalldata(credit).slice(2), "hex")).setTransactionMemo("qvitrn/v1-retire withdraw"));
      let back = null;
      if (w.status === "SUCCESS") back = await exec(c, () => new sdk.TransferTransaction().addTokenTransfer(TOKEN, r.account, -credit).addTokenTransfer(TOKEN, FAUCET2, credit).setTransactionMemo("qvitrn/v1-retire return to PQFaucet2"));
      log.b.push({ user: r.user, account: r.account, credit, withdraw: w, returned: back }); save();
      console.log("B", r.user.slice(0, 10), credit, w.status, back?.status);
    } catch (e) { log.b.push({ user: r.user, error: String(e.message).slice(0, 120) }); save(); console.log("B err", r.user.slice(0, 10), String(e.message).slice(0, 80)); }
    finally { c.close(); }
  });
}
save(); op.close(); process.exit(0);
