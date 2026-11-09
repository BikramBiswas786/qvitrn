import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
const require = createRequire("/workspace/qvitrn/package.json");
const { JsonRpcProvider, Wallet, Contract } = require("ethers");
const provider = new JsonRpcProvider("https://testnet.hashio.io/api", 296, { staticNetwork: true });
const opRaw = process.env.HEDERA_TESTNET_PRIVATE_KEY.replace(/^0x/, "");
const op = new Wallet(opRaw.length > 64 ? opRaw.slice(-64) : opRaw, provider);
const owners = JSON.parse(readFileSync("/workspace/secrets/owner-test-wallets.json", "utf8")).wallets;
const W = (id) => new Wallet(owners.find(w => w.id === id).privHex.replace(/^0x/, "").slice(-64), provider);
const g2 = W("0.0.11353312"), g3 = W("0.0.11353344");
const v1 = JSON.parse(readFileSync("deployed.json", "utf8"));
const v2 = JSON.parse(readFileSync("deployed2.json", "utf8"));
const backup = JSON.parse(readFileSync("/workspace/secrets/backup-desk.json", "utf8"));
const { abi } = JSON.parse(readFileSync("PQFaucet2.json", "utf8"));
const v1abi = ["function pause()", "function paused() view returns (bool)", "function withdraw(address,uint256,uint256,uint256)", "function approvals(bytes32) view returns (uint256)"];
const log = [];
const step = async (k, p) => { const tx = await p; const r = await tx.wait(); console.log(k, r.hash, r.status); log.push({ k, tx: r.hash, status: r.status }); return r; };
// 1. pause v1 (any one guardian; use owner 0.0.11353312)
const c1g2 = new Contract(v1.evm, v1abi, g2);
if (!(await c1g2.paused())) await step("v1-pause-by-0.0.11353312", c1g2.pause({ gasLimit: 100_000 }));
await new Promise(r => setTimeout(r, 5000));
// 2. withdraw everything from v1 to v2 with the two owner guardians (no operator)
const acct = await fetch(`https://testnet.mirrornode.hedera.com/api/v1/accounts/${v1.id}?transactions=false`).then(r => r.json());
const hbar = BigInt(acct.balance.balance);
const tok = BigInt((acct.balance.tokens.find(t => t.token_id === "0.0.11345194") || { balance: 0 }).balance);
console.log("v1 holds", hbar, tok); log.push({ k: "v1-balance-before", tinybars: String(hbar), qvusd: String(tok) });
const tag = BigInt(Date.now());
await step("v1-withdraw-approve-0.0.11353312", new Contract(v1.evm, v1abi, g2).withdraw(v2.evm, hbar, tok, tag, { gasLimit: 400_000 }));
await step("v1-withdraw-approve-0.0.11353344-executes", new Contract(v1.evm, v1abi, g3).withdraw(v2.evm, hbar, tok, tag, { gasLimit: 400_000 }));
// 3. second desk via 2-of-3 owner guardians
const dtag = BigInt(Date.now());
await step("v2-setDesk-backup-approve-0.0.11353312", new Contract(v2.evm, abi, g2).setDesk(backup.evm, true, dtag, { gasLimit: 200_000 }));
await step("v2-setDesk-backup-approve-0.0.11353344-executes", new Contract(v2.evm, abi, g3).setDesk(backup.evm, true, dtag, { gasLimit: 200_000 }));
const c2 = new Contract(v2.evm, abi, op);
console.log("isDesk backup", await c2.isDesk(backup.evm), "isDesk op", await c2.isDesk(op.address));
writeFileSync("migrate2-log.json", JSON.stringify({ v1: v1.id, v2: v2.id, backupDesk: { id: backup.id, evm: backup.evm, createTx: backup.createTx }, tag: String(tag), dtag: String(dtag), log }, null, 2));
process.exit(0);
