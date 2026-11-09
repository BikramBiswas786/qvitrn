// Gate top-up drill: the backup desk calls PQFaucet2.fundGate(1000, ref) exactly as the server's topUpGate does, then the same ref again (must revert "ref").
import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
const require = createRequire("/workspace/qvitrn/package.json");
const { JsonRpcProvider, Wallet, Contract, keccak256, toUtf8Bytes } = require("ethers");
const provider = new JsonRpcProvider("https://testnet.hashio.io/api", 296, { staticNetwork: true });
const backup = JSON.parse(readFileSync("/workspace/secrets/backup-desk.json", "utf8"));
const desk = new Wallet(backup.privateKey, provider);
const v2 = JSON.parse(readFileSync("deployed2.json", "utf8"));
const { abi } = JSON.parse(readFileSync("PQFaucet2.json", "utf8"));
const f = new Contract(v2.evm, abi, desk);
const ref = keccak256(toUtf8Bytes(`q-vitrn/faucet-ref@1\ngate-topup\ndrill-${Date.now()}`));
const bal = async (id) => (await fetch(`https://testnet.mirrornode.hedera.com/api/v1/accounts/${id}/tokens?token.id=0.0.11345194`).then(r => r.json())).tokens[0].balance;
const before = { gate: await bal("0.0.11380194"), faucet: await bal("0.0.11383404"), operator: await bal("0.0.10015230") };
const r = await (await f.fundGate(1000, ref, { gasLimit: 150_000 })).wait();
let replay; try { await f.fundGate.staticCall(1000, ref, { gasLimit: 150_000 }); replay = "no revert"; } catch (e) { replay = "reverts: " + (e.reason ?? e.shortMessage); }
await new Promise(x => setTimeout(x, 6000));
const after = { gate: await bal("0.0.11380194"), faucet: await bal("0.0.11383404"), operator: await bal("0.0.10015230") };
const out = { by: `backup desk ${backup.id}`, ref, tx: r.hash, status: r.status, before, after, replaySameRef: replay };
writeFileSync("topup-drill.json", JSON.stringify(out, null, 2)); console.log(JSON.stringify(out));
