// Batch-migrate the v1 snapshot into PQSpendGate2 (desk call, operator; each user once).
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
const require = createRequire("/workspace/qvitrn/package.json");
const sdk = require("@hiero-ledger/sdk");
const { gate2MigrateCalldata, gateReadCalldata } = await import("/workspace/qvitrn/src/lib/qvitrn/onboard-core.mjs");
const GATE2 = JSON.parse(readFileSync("deployed.json", "utf8"));
const snap = JSON.parse(readFileSync("snapshot.json", "utf8"));
const raw = process.env.HEDERA_TESTNET_PRIVATE_KEY.replace(/^0x/, ""); const key = raw.length > 64 ? raw.slice(-64) : raw;
const c = sdk.Client.forTestnet().setOperator("0.0.10015230", sdk.PrivateKey.fromStringECDSA(key));
const call = async (data) => (await (await fetch("https://testnet.hashio.io/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_call", params: [{ from: "0x620b69e63699edf397146d1306e38fc9f289f981", to: GATE2.evm, data, gas: "0xe4e1c0" }, "latest"] }) })).json());
const todo = [];
for (const r of snap.rows) {
  const pk = await call(gateReadCalldata("pqKeyOf", r.user));
  if (/[1-9a-f]/.test((pk.result ?? "0x").slice(2))) continue; // already in v2 (lazy migration or a new bind)
  todo.push({ user: r.user, pkKeccak: r.pkHash, credit: Number(r.credit), nonce: Number(r.nonce) });
}
console.log("to migrate", todo.length, "of", snap.rows.length);
const log = [];
for (let i = 0; i < todo.length; i += 20) {
  const rows = todo.slice(i, i + 20);
  const data = gate2MigrateCalldata(rows);
  const sim = await call(data);
  if (sim.error) { console.log("sim fail", i, sim.error.message); log.push({ i, error: sim.error.message }); continue; }
  const tx = await new sdk.ContractExecuteTransaction().setContractId(GATE2.id).setGas(Math.min(14_000_000, 200_000 + rows.length * 160_000)).setFunctionParameters(Buffer.from(data.slice(2), "hex")).setTransactionMemo("qvitrn/gate-migrate@2 batch").execute(c);
  const rc = await tx.getReceipt(c).catch((e) => ({ status: { toString: () => String(e.message).slice(0, 120) } }));
  const row = { i, n: rows.length, credit: rows.reduce((a, r) => a + r.credit, 0), tx: tx.transactionId.toString(), status: rc.status.toString() };
  console.log(JSON.stringify(row)); log.push(row);
}
writeFileSync("migrate-log.json", JSON.stringify({ at: new Date().toISOString(), todo: todo.length, log }, null, 1));
process.exit(0);
