import { createRequire } from "node:module";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
const require = createRequire("/workspace/qvitrn/package.json");
const { JsonRpcProvider, Wallet, parseUnits } = require("ethers");
const file = "/workspace/secrets/backup-desk.json";
const provider = new JsonRpcProvider("https://testnet.hashio.io/api", 296, { staticNetwork: true });
let rec = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
if (!rec) { const w = Wallet.createRandom(); rec = { role: "PQFaucet2 backup desk (testnet)", evm: w.address.toLowerCase(), privateKey: w.privateKey }; writeFileSync(file, JSON.stringify(rec, null, 1), { mode: 0o600 }); }
console.log("backup desk evm", rec.evm);
const owners = JSON.parse(readFileSync("/workspace/secrets/owner-test-wallets.json", "utf8")).wallets;
const g3 = new Wallet(owners.find(w => w.id === "0.0.11353344").privHex.replace(/^0x/, "").slice(-64), provider);
let acct = await fetch(`https://testnet.mirrornode.hedera.com/api/v1/accounts/${rec.evm}`).then(r => r.ok ? r.json() : null);
if (!acct) {
  // HBAR value in JSON-RPC is in weibars (1 HBAR = 1e18)
  const tx = await g3.sendTransaction({ to: rec.evm, value: parseUnits("30", 18), gasLimit: 800_000 });
  const rc = await tx.wait();
  console.log("create tx", rc.hash, rc.status);
  rec.createTx = rc.hash; rec.fundedBy = "0.0.11353344";
  for (let i = 0; i < 15 && !acct; i++) { await new Promise(r => setTimeout(r, 2000)); acct = await fetch(`https://testnet.mirrornode.hedera.com/api/v1/accounts/${rec.evm}`).then(r => r.ok ? r.json() : null); }
}
rec.id = acct.account; writeFileSync(file, JSON.stringify(rec, null, 1), { mode: 0o600 });
console.log("backup desk id", rec.id, "balance", acct.balance.balance / 1e8, "createTx", rec.createTx);
