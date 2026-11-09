import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
const require = createRequire("/workspace/qvitrn/package.json");
const { ContractFactory, JsonRpcProvider, Wallet, Contract } = require("ethers");
const { abi, bytecode } = JSON.parse(readFileSync("/workspace/gate2/PQSpendGate2.json", "utf8"));
const raw = process.env.HEDERA_TESTNET_PRIVATE_KEY.replace(/^0x/, ""); const key = raw.length > 64 ? raw.slice(-64) : raw;
const provider = new JsonRpcProvider("https://testnet.hashio.io/api", 296, { staticNetwork: true });
const wallet = new Wallet(key, provider);
const TOKEN = "0x" + (11345194).toString(16).padStart(40, "0");
const TREASURY = "0xec7296bc15f667a4269adb768733e28751788f7d"; // PQFaucet2 0.0.11383404
const guardians = ["0x620b69e63699edf397146d1306e38fc9f289f981", "0xe05b27daacb0a787a2b4b16c5adaac3b93121d36", "0xbd28cc18f4beeaa4da484d3d3a153871f2887649"];
const desks = [guardians[0], "0x71d1b8b513bfb25e0deca429b04b34291cd6058c"]; // operator, backup desk 0.0.11383399
const f = new ContractFactory(abi, "0x" + bytecode, wallet);
const d = await f.deploy(TOKEN, TREASURY, guardians, 2, desks, 5n, 60n, { gasLimit: 4_000_000 });
const rc = await d.deploymentTransaction().wait();
const evm = (await d.getAddress()).toLowerCase();
console.log("deployed", evm, rc.hash, rc.status);
let id = "";
for (let i = 0; i < 20 && !id; i++) { await new Promise(r => setTimeout(r, 2000)); const m = await fetch(`https://testnet.mirrornode.hedera.com/api/v1/contracts/${evm}`).then(r => r.json()); id = m.contract_id ?? ""; }
console.log("id", id);
const c = new Contract(evm, abi, wallet);
const a = await (await c.associate({ gasLimit: 1_000_000 })).wait();
console.log("assoc", a.hash, a.status, "isDesk backup", await c.isDesk(desks[1]));
writeFileSync("/workspace/gate2/deployed.json", JSON.stringify({ id, evm, deployTx: rc.hash, assocTx: a.hash, guardians, desks, treasury: TREASURY, maxPerSpend: 5, maxPerDay: 60 }, null, 2));
