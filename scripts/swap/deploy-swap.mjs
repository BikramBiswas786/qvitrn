/**
 * Deploy HbarQvusdSwap, associate QVUSD, move inventory from PQFaucet2, try one 1 HBAR swap.
 * Keys come from the environment. Nothing secret is written.
 *   HEDERA_OPERATOR_KEY  0.0.10015230
 *   SWAP_GUARDIAN_KEY    0.0.11353312 (second faucet guardian; threshold is 2)
 *   SWAP_BUYER_KEY       account that pays 1 testnet HBAR (defaults to the guardian)
 */
import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
const require = createRequire("/tmp/qvitrn/package.json");
const solc = require("solc");
const sdk = require("@hiero-ledger/sdk");
const { Contract, ContractFactory, JsonRpcProvider, Wallet } = require("ethers");

if (process.env.SWAP_DEPLOY_AGAIN !== "1") {
  console.error("Already live at 0.0.11389755. Set SWAP_DEPLOY_AGAIN=1 only if you mean to deploy a second counter.");
  process.exit(1);
}
const TOKEN = "0.0.11345194";
const FAUCET = "0.0.11383404";
const FAUCET_EVM = "0xec7296bc15f667a4269adb768733e28751788f7d";
const INVENTORY = 10_000n;
const provider = new JsonRpcProvider("https://testnet.hashio.io/api", 296, { staticNetwork: true });

function keyFrom(name) {
  const raw = (process.env[name] ?? "").replace(/^0x/, "").trim();
  if (!/^[0-9a-fA-F]{64}$/.test(raw)) throw new Error(`${name} is missing`);
  return raw;
}

function entity(id) {
  const [shard, realm, num] = id.split(".").map((p) => BigInt(p));
  const out = Buffer.alloc(20);
  out.writeUInt32BE(Number(shard), 0);
  out.writeUInt32BE(Number(realm >> 32n), 4);
  out.writeUInt32BE(Number(realm & 0xffffffffn), 8);
  out.writeUInt32BE(Number(num >> 32n), 12);
  out.writeUInt32BE(Number(num & 0xffffffffn), 16);
  return "0x" + out.toString("hex");
}

const source = readFileSync(new URL("../../contracts/HbarQvusdSwap.sol", import.meta.url), "utf8");
const compiled = JSON.parse(solc.compile(JSON.stringify({
  language: "Solidity",
  sources: { "HbarQvusdSwap.sol": { content: source } },
  settings: { evmVersion: "paris", optimizer: { enabled: true, runs: 200 }, outputSelection: { "*": { "*": ["abi", "evm.bytecode.object"] } } },
})));
const errors = (compiled.errors ?? []).filter((e) => e.severity === "error");
if (errors.length) throw new Error(errors.map((e) => e.formattedMessage).join("\n"));
const contract = compiled.contracts["HbarQvusdSwap.sol"].HbarQvusdSwap;
const abi = contract.abi;
const bytecode = contract.evm.bytecode.object;

const operatorKey = keyFrom("HEDERA_OPERATOR_KEY");
const guardianKey = keyFrom("SWAP_GUARDIAN_KEY");
const buyerKey = process.env.SWAP_BUYER_KEY ? keyFrom("SWAP_BUYER_KEY") : guardianKey;
const operator = new Wallet(operatorKey, provider);
const guardian = new Wallet(guardianKey, provider);
const buyer = new Wallet(buyerKey, provider);

const factory = new ContractFactory(abi, "0x" + bytecode, operator);
const deployed = await factory.deploy(entity(TOKEN), { gasLimit: 1_500_000 });
const dep = await deployed.deploymentTransaction().wait();
if (!dep || dep.status !== 1) throw new Error("deploy failed");
const evm = await deployed.getAddress();
let contractId = "";
for (let i = 0; i < 12; i++) {
  const body = await fetch(`https://testnet.mirrornode.hedera.com/api/v1/contracts/${evm}`).then((r) => r.json());
  if (body.contract_id) { contractId = body.contract_id; break; }
  await new Promise((r) => setTimeout(r, 1500));
}
if (!contractId) throw new Error(`no contract id for ${evm}`);
console.log("deployed", contractId, evm, dep.hash);

const swap = new Contract(evm, abi, operator);
const assoc = await swap.associate({ gasLimit: 1_500_000 });
const assocRc = await assoc.wait();
console.log("associate", assocRc.hash, assocRc.status);

const faucetAbi = ["function withdraw(address to, uint256 tinybars, uint256 qvusd, uint256 tag)"];
const tag = BigInt(Date.now());
const opFaucet = new Contract(FAUCET_EVM, faucetAbi, operator);
const gFaucet = new Contract(FAUCET_EVM, faucetAbi, guardian);
const first = await opFaucet.withdraw(evm, 0, INVENTORY, tag, { gasLimit: 800_000 });
const firstRc = await first.wait();
console.log("withdraw-1", firstRc.hash, firstRc.status);
const second = await gFaucet.withdraw(evm, 0, INVENTORY, tag, { gasLimit: 900_000 });
const secondRc = await second.wait();
console.log("withdraw-2", secondRc.hash, secondRc.status);

let qv = 0;
for (let i = 0; i < 12; i++) {
  const body = await fetch(`https://testnet.mirrornode.hedera.com/api/v1/accounts/${contractId}/tokens?token.id=${TOKEN}&limit=1`).then((r) => r.json());
  qv = Number(body.tokens?.[0]?.balance ?? 0);
  if (qv >= Number(INVENTORY)) break;
  await new Promise((r) => setTimeout(r, 1500));
}
console.log("inventory", qv);

const buyerSwap = new Contract(evm, abi, buyer);
const before = await buyerSwap.bought(buyer.address);
const tx = await buyerSwap.swap({ value: 10n ** 18n, gasLimit: 1_200_000 });
const rc = await tx.wait();
const after = await buyerSwap.bought(buyer.address);
console.log("swap", rc.hash, rc.status, "bought", before.toString(), "->", after.toString());

let admin = "immutable at creation";
try {
  const client = sdk.Client.forTestnet().setOperator("0.0.10015230", sdk.PrivateKey.fromStringECDSA(operatorKey));
  const buried = sdk.PrivateKey.generateECDSA();
  const update = await new sdk.ContractUpdateTransaction().setContractId(contractId).setAdminKey(buried.publicKey).setMaxTransactionFee(new sdk.Hbar(5)).execute(client);
  const urc = await update.getReceipt(client);
  admin = urc.status.toString();
  client.close();
} catch (err) {
  admin = err instanceof Error ? err.message.split("\n")[0].slice(0, 180) : "update failed";
}

const paper = {
  v: "q-vitrn/hbar-swap@1",
  contract: "HbarQvusdSwap",
  source: "contracts/HbarQvusdSwap.sol",
  contractId,
  contractEvm: evm,
  token: TOKEN,
  faucet: FAUCET,
  inventoryQvusd: qv,
  qvusdPerHbar: 50,
  maxHbarPerTx: 2,
  maxQvusdPerAddress: 200,
  adminKey: admin,
  deployTx: dep.hash,
  associateTx: assocRc.hash,
  fundTxs: [firstRc.hash, secondRc.hash],
  drill: { buyer: buyer.address, tx: rc.hash, qvusd: 50 },
  note: "Fixed rate. Same transaction or a revert. Not an AMM. Testnet QVUSD is not a dollar. HBAR paid in stays in the contract.",
};
writeFileSync(new URL("../../public/papers/hbar-swap.json", import.meta.url), JSON.stringify(paper, null, 2) + "\n");
console.log("wrote", contractId);
