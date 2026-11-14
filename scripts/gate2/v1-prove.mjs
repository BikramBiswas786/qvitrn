// Step 1: drain v1's unbacked QVUSD (desk credit -> held wallet withdraw -> return to PQFaucet2) so v1 holds 0 QVUSD.
// Step 2: on-chain proof attempts (v1 withdraw / v1 spend / v1 credit all revert); v2 spend for a migrated wallet works on the live site.
import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
const require = createRequire("/workspace/qvitrn/package.json");
const sdk = require("@hiero-ledger/sdk");
const { Wallet, id, keccak256, toUtf8Bytes } = require("ethers");
const { ml_dsa65 } = require("@noble/post-quantum/ml-dsa.js");
const core = await import("/workspace/qvitrn/src/lib/qvitrn/onboard-core.mjs");
const V1 = { id: "0.0.11380194", evm: "0x2fe108246ebff690629837415473e39294914e61" };
const FAUCET2 = "0.0.11383404", TOKEN = "0.0.11345194", OP = "0.0.10015230", OPEVM = "0x620b69e63699edf397146d1306e38fc9f289f981";
const M = "https://testnet.mirrornode.hedera.com/api/v1", SITE = process.env.SITE || "https://qvitrn.vercel.app";
const raw = process.env.HEDERA_TESTNET_PRIVATE_KEY.replace(/^0x/, ""); const op = sdk.Client.forTestnet().setOperator(OP, sdk.PrivateKey.fromStringECDSA(raw.length > 64 ? raw.slice(-64) : raw));
const keys = new Map(); for (const m of readFileSync("/workspace/secrets/e2e-fresh-keys.json", "utf8").matchAll(/[0-9a-fA-F]{64,}/g)) { try { const k = m[0].slice(-64); keys.set(new Wallet("0x" + k).address.toLowerCase(), k); } catch {} }
const bal = JSON.parse(readFileSync("balances.json", "utf8")).filter(r => keys.has(r.user));
const sel = (s) => id(s).slice(2, 10); const w = (v) => (typeof v === "string" ? v.replace(/^0x/, "") : BigInt(v).toString(16)).padStart(64, "0");
const call = async (to, data, from = OPEVM) => { for (let t = 0; t < 5; t++) { try { const j = await (await fetch("https://testnet.hashio.io/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_call", params: [{ from, to, data }, "latest"] }) })).json(); return j.error ? { revert: core.revertReason(j.error.data) || j.error.message } : { result: j.result }; } catch { await new Promise(r => setTimeout(r, 1000)); } } };
const exec = async (client, build) => { const tx = await build().execute(client); const rc = await tx.getReceipt(client).catch(e => ({ status: { toString: () => String(e.status ?? e.message).slice(0, 80) } })); return { tx: tx.transactionId.toString(), status: rc.status.toString() }; };
const clientFor = async (r) => { const a = await (await fetch(`${M}/accounts/${r.user}?transactions=false`)).json(); return { c: sdk.Client.forTestnet().setOperator(a.account, sdk.PrivateKey.fromStringECDSA(keys.get(r.user))), account: a.account, hbar: a.balance.balance / 1e8 }; };
const v1bal = async () => Number((await (await fetch(`${M}/accounts/${V1.id}/tokens?token.id=${TOKEN}`)).json()).tokens?.[0]?.balance ?? 0);
const out = { at: new Date().toISOString() };
const [W, W2] = [bal[0], bal[1]];
const step = process.argv[2] || "all";

if (step === "drain" || step === "all") {
  const surplus = await v1bal(); out.surplusBefore = surplus;
  if (surplus > 0) {
    const { c, account } = await clientFor(W);
    const cr = "0x" + sel("credit(address,uint256)") + w(W.user) + w(surplus);
    out.drainCredit = await exec(op, () => new sdk.ContractExecuteTransaction().setContractId(V1.id).setGas(90_000).setFunctionParameters(Buffer.from(cr.slice(2), "hex")).setTransactionMemo("qvitrn/v1-retire surplus credit"));
    await new Promise(r => setTimeout(r, 4000));
    out.drainWithdraw = await exec(c, () => new sdk.ContractExecuteTransaction().setContractId(V1.id).setGas(70_000).setFunctionParameters(Buffer.from(core.withdrawCalldata(surplus).slice(2), "hex")).setTransactionMemo("qvitrn/v1-retire surplus withdraw"));
    if (out.drainWithdraw.status === "SUCCESS") out.drainReturn = await exec(c, () => new sdk.TransferTransaction().addTokenTransfer(TOKEN, account, -surplus).addTokenTransfer(TOKEN, FAUCET2, surplus).setTransactionMemo("qvitrn/v1-retire surplus to PQFaucet2"));
    c.close();
  }
  await new Promise(r => setTimeout(r, 5000)); out.v1BalanceAfter = await v1bal();
}

if (step === "attempt" || step === "all") {
  const tot = await call(V1.evm, "0x" + sel("totalCredit()")); out.v1TotalCredit = Number(BigInt(tot.result));
  const outside = "0x0d1ab75fa774970368b7fbee92c3b89f703078ef";
  out.sim = {
    v1WithdrawMigratedHeld: await call(V1.evm, core.withdrawCalldata(1), W2.user),
    v1WithdrawOutside: await call(V1.evm, core.withdrawCalldata(1), outside),
    v1SpendOutsideByDesk: await call(V1.evm, core.spendCalldata({ user: outside, amount: 1, service: "v1-retire", authHash: keccak256(toUtf8Bytes("probe" + Date.now())), nonce: 11 })),
    v1CreditByDesk: await call(V1.evm, "0x" + sel("credit(address,uint256)") + w(W2.user) + w(1)),
  };
  const { c } = await clientFor(W2);
  out.realV1WithdrawFromMigratedWallet = { wallet: W2.user, ...(await exec(c, () => new sdk.ContractExecuteTransaction().setContractId(V1.id).setGas(70_000).setFunctionParameters(Buffer.from(core.withdrawCalldata(W2.v1 || 1).slice(2), "hex")).setTransactionMemo("qvitrn/v1-retire proof withdraw"))) };
  out.realV1CreditByDesk = await exec(op, () => new sdk.ContractExecuteTransaction().setContractId(V1.id).setGas(90_000).setFunctionParameters(Buffer.from(("0x" + sel("credit(address,uint256)") + w(W2.user) + w(1)).slice(2), "hex")).setTransactionMemo("qvitrn/v1-retire proof credit"));
  // v2 still works for the same migrated wallet: it binds a fresh ML-DSA-65 key itself, then pays 1 QVUSD through the live site.
  const kp = ml_dsa65.keygen(crypto.getRandomValues(new Uint8Array(32)));
  const pkKeccak = core.keccakHex(kp.publicKey);
  out.v2Before = { credit: Number(BigInt((await call(core.GATE_EVM, core.gateReadCalldata("creditOf", W2.user))).result)), nonce: Number(BigInt((await call(core.GATE_EVM, core.gateReadCalldata("nonceOf", W2.user))).result)) };
  out.v2Bind = await exec(c, () => new sdk.ContractExecuteTransaction().setContractId(core.GATE_ID).setGas(80_000).setFunctionParameters(Buffer.from((core.SELECTORS.bindKey + w(pkKeccak)), "hex")).setTransactionMemo("qvitrn/v1-retire proof v2 bind"));
  c.close();
  await new Promise(r => setTimeout(r, 6000));
  const request = core.keccakHex(new TextEncoder().encode("x")); const reqHash = require("node:crypto").createHash("sha384").update("v1-retire-proof " + Date.now()).digest("hex");
  let nonce = out.v2Before.nonce + 1, res;
  for (let i = 0; i < 6; i++) {
    const msg = core.spendMessage({ evm: W2.user, service: "seal", amount: 1, nonce, request: reqHash });
    const sig = ml_dsa65.sign(new TextEncoder().encode(msg), kp.secretKey);
    res = await (await fetch(`${SITE}/api/onboard`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "spend", evm: W2.user, service: "seal", amount: 1, nonce, request: reqHash, publicKeyHex: Buffer.from(kp.publicKey).toString("hex"), signatureHex: Buffer.from(sig).toString("hex") }) })).json();
    if (res.ok) break; if (res.expectedNonce) nonce = res.expectedNonce; await new Promise(r => setTimeout(r, 3000));
  }
  out.v2SpendLive = { ok: res.ok, spendTx: res.spendTx, spendDesk: res.spendDesk, creditLeft: res.creditLeft, sequence: res.sequence, detail: res.detail };
}
writeFileSync(`prove-${step}.json`, JSON.stringify(out, null, 1)); console.log(JSON.stringify(out, null, 1)); op.close(); process.exit(0);
