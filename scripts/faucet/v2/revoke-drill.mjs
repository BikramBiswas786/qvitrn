import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
const require = createRequire("/workspace/qvitrn/package.json");
const { JsonRpcProvider, Wallet, Contract, Interface } = require("ethers");
const provider = new JsonRpcProvider("https://testnet.hashio.io/api", 296, { staticNetwork: true });
const owners = JSON.parse(readFileSync("/workspace/secrets/owner-test-wallets.json", "utf8")).wallets;
const W = (id) => new Wallet(owners.find(w => w.id === id).privHex.replace(/^0x/, "").slice(-64), provider);
const g2 = W("0.0.11353312"), g3 = W("0.0.11353344");
const v2 = JSON.parse(readFileSync("deployed2.json", "utf8"));
const { abi } = JSON.parse(readFileSync("PQFaucet2.json", "utf8"));
const out = { stray: {}, drill: [] };
// Stray v1 approval: decode it and try the second approval as a dry run.
const strayHash = "0x16de319d4ce482ab163bf6d8bea2cb792e32b17fafaae36c7608b7e53d63d16d";
const tx = await fetch(`https://testnet.mirrornode.hedera.com/api/v1/contracts/results/${strayHash}`).then(r => r.json());
const iface = new Interface(["function withdraw(address,uint256,uint256,uint256)", "function approvals(bytes32) view returns (uint256)", "function executed(bytes32) view returns (bool)", "function paused() view returns (bool)"]);
const args = iface.decodeFunctionData("withdraw", tx.function_parameters);
const strayContract = tx.to;
const c = new Contract(strayContract, iface, g2);
let second;
try { await c.withdraw.staticCall(...args, { gasLimit: 400_000 }); second = "would succeed"; } catch (e) { second = "reverts: " + (e.reason ?? e.shortMessage ?? String(e.message)).slice(0, 120); }
const acct = await fetch(`https://testnet.mirrornode.hedera.com/api/v1/contracts/${strayContract}`).then(r => r.json());
const bal = await fetch(`https://testnet.mirrornode.hedera.com/api/v1/accounts/${acct.contract_id}?transactions=false`).then(r => r.json());
out.stray = { tx: strayHash, contract: acct.contract_id, evm: strayContract, args: args.map(String), paused: await c.paused(), hbarTinybars: bal.balance.balance, tokens: bal.balance.tokens, secondApprovalDryRun: second };
console.log("stray", JSON.stringify(out.stray));
// v2 revoke drill.
const f2 = new Contract(v2.evm, abi, g2), f3 = new Contract(v2.evm, abi, g3);
const tag = BigInt(Date.now());
const wargs = [g2.address, 1n, 0n, tag];
const id = await f2.withdrawId(...wargs);
const step = async (k, p) => { const t = await p; const r = await t.wait(); const a = await f2.approvals(id); console.log(k, r.hash, r.status, "approvals", a); out.drill.push({ k, tx: r.hash, status: r.status, approvals: String(a) }); };
await step("approve-0.0.11353312", f2.withdraw(...wargs, { gasLimit: 300_000 }));
await step("revoke-0.0.11353312", f2.revoke(id, { gasLimit: 200_000 }));
let again; try { await f3.revoke.staticCall(id, { gasLimit: 200_000 }); again = "no revert"; } catch (e) { again = "reverts: " + (e.reason ?? e.shortMessage); }
out.drill.push({ k: "revoke-by-guardian-without-approval (dry run)", result: again });
await step("approve-0.0.11353344", f3.withdraw(...wargs, { gasLimit: 300_000 }));
out.drill.push({ k: "executed-after-two-separate-approvals-with-a-revoke-between", executed: await f2.executed(id) });
await step("revoke-0.0.11353344", f3.revoke(id, { gasLimit: 200_000 }));
out.id = id; out.tag = String(tag);
writeFileSync("revoke-drill.json", JSON.stringify(out, null, 2));
console.log(JSON.stringify(out.drill));
