/**
 * Deploy ServicePass, fund it, prove the operator cannot pull the balance,
 * and claim once from a second account. Keys come from the environment.
 * HEDERA_OPERATOR_KEY deploys. PASS_FUNDER_KEY and PASS_CLAIMER_KEY sign the rest.
 */
import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
import { keccak_256 } from "@noble/hashes/sha3.js";

const requireSdk = createRequire(new URL("../package.json", import.meta.url));
const sdk = requireSdk("@hiero-ledger/sdk");
const { JsonRpcProvider, Wallet, ContractFactory, Contract } = requireSdk("ethers");
const { ml_dsa65 } = requireSdk("@noble/post-quantum/ml-dsa.js");

const PASS_CLAIM_AMOUNT = 10_000;
function passMessage(accountId, evm, amount) {
  return `q-vitrn/pass@1\n${accountId}\n${evm.toLowerCase()}\n${amount}`;
}
function utf8(value) {
  return new TextEncoder().encode(value);
}
function toHex(bytes) {
  return Buffer.from(bytes).toString("hex");
}

const OPERATOR = "0.0.10015230";
const FUNDER = process.env.PASS_FUNDER_ID || "0.0.10729772";
const CLAIMER = process.env.PASS_CLAIMER_ID || "0.0.10721162";
const CLAIMER_EVM = (process.env.PASS_CLAIMER_EVM || "0xd7d4789b59ff215403519ba08da384f89c95da41").toLowerCase();
const TOKEN = "0.0.11345194";
const AMOUNT = PASS_CLAIM_AMOUNT;
const FUND = AMOUNT * 20;
const TOPIC = "0.0.11345042";

function entityAddress(id) {
  const [shard, realm, num] = id.split(".").map((part) => BigInt(part));
  const out = Buffer.alloc(20);
  out.writeUInt32BE(Number(shard), 0);
  out.writeUInt32BE(Number(realm >> 32n), 4);
  out.writeUInt32BE(Number(realm & 0xffffffffn), 8);
  out.writeUInt32BE(Number(num >> 32n), 12);
  out.writeUInt32BE(Number(num & 0xffffffffn), 16);
  return "0x" + out.toString("hex");
}

function keyFrom(name) {
  const raw = (process.env[name] ?? "").replace(/^0x/, "").trim();
  if (!/^[0-9a-fA-F]{64}$/.test(raw)) throw new Error(`${name} is missing.`);
  return raw;
}

function compile() {
  let solc;
  try {
    solc = requireSdk("solc");
  } catch {
    throw new Error("solc is not installed. Run npm install solc in this repo, then run the script again.");
  }
  const source = readFileSync(new URL("../contracts/ServicePass.sol", import.meta.url), "utf8");
  const input = {
    language: "Solidity",
    sources: { "ServicePass.sol": { content: source } },
    settings: {
      evmVersion: "paris",
      optimizer: { enabled: true, runs: 200 },
      outputSelection: { "*": { "*": ["abi", "evm.bytecode.object"] } },
    },
  };
  const output = JSON.parse(solc.compile(JSON.stringify(input)));
  const errors = (output.errors ?? []).filter((item) => item.severity === "error");
  if (errors.length) throw new Error(errors.map((item) => item.formattedMessage).join("\n"));
  const contract = output.contracts["ServicePass.sol"].ServicePass;
  return { abi: contract.abi, bytecode: contract.evm.bytecode.object };
}

async function tokenBalance(accountId) {
  const res = await fetch(
    `https://testnet.mirrornode.hedera.com/api/v1/accounts/${accountId}/tokens?token.id=${TOKEN}&limit=1`,
  );
  const body = await res.json();
  return body.tokens?.[0] ? Number(body.tokens[0].balance) : 0;
}

async function waitBalance(accountId, ready) {
  let last = 0;
  for (let attempt = 0; attempt < 16; attempt++) {
    last = await tokenBalance(accountId);
    if (ready(last)) return last;
    await new Promise((resolve) => setTimeout(resolve, 1500));
  }
  return last;
}

const operatorKey = keyFrom("HEDERA_OPERATOR_KEY");
const funderKey = keyFrom("PASS_FUNDER_KEY");
const claimerKey = keyFrom("PASS_CLAIMER_KEY");
const compiled = compile();
const client = sdk.Client.forTestnet();
client.setOperator(sdk.AccountId.fromString(OPERATOR), sdk.PrivateKey.fromStringECDSA(operatorKey));

const provider = new JsonRpcProvider("https://testnet.hashio.io/api");
const wallet = new Wallet(operatorKey, provider);
let contractId = process.env.PASS_CONTRACT_ID || "";
let contractEvm = process.env.PASS_CONTRACT_EVM || "";
let adminStatus = process.env.PASS_ADMIN_STATUS || "resumed";
if (!contractId || !contractEvm) {
  const factory = new ContractFactory(compiled.abi, "0x" + compiled.bytecode, wallet);
  const deployed = await factory.deploy(entityAddress(TOKEN), AMOUNT, { gasLimit: 2_000_000 });
  const evmReceipt = await deployed.deploymentTransaction().wait();
  if (!evmReceipt || evmReceipt.status !== 1) throw new Error("Deploy failed.");
  contractEvm = await deployed.getAddress();
  let mirrorContract = {};
  for (let attempt = 0; attempt < 10; attempt++) {
    mirrorContract = await fetch(`https://testnet.mirrornode.hedera.com/api/v1/contracts/${contractEvm}`).then((res) =>
      res.json(),
    );
    if (mirrorContract.contract_id) break;
    await new Promise((resolve) => setTimeout(resolve, 1500));
  }
  contractId = mirrorContract.contract_id;
  if (!contractId) throw new Error(`No contract id for ${contractEvm}`);
  console.log("contract", contractId, contractEvm);
  adminStatus = "not-attempted";
  try {
    const buried = sdk.PrivateKey.generateECDSA();
    const update = await new sdk.ContractUpdateTransaction()
      .setContractId(contractId)
      .setAdminKey(buried.publicKey)
      .setMaxTransactionFee(new sdk.Hbar(5))
      .execute(client);
    const updateReceipt = await update.getReceipt(client);
    adminStatus = updateReceipt.status.toString();
  } catch (error) {
    adminStatus = error?.status?.toString?.() ?? String(error?.message ?? error);
  }
  console.log("admin rotate", adminStatus);
} else {
  console.log("resume", contractId, contractEvm);
}

const pass = new Contract(contractEvm, compiled.abi, wallet);
async function evmSend(signer, fn) {
  const bound = pass.connect(signer);
  try {
    const tx = await fn(bound);
    const receipt = await tx.wait();
    return { ok: receipt.status === 1, status: receipt.status === 1 ? "SUCCESS" : "REVERT", hash: tx.hash };
  } catch (error) {
    return {
      ok: false,
      status: String(error?.shortMessage ?? error?.message ?? error).slice(0, 180),
      hash: error?.receipt?.hash ?? "",
    };
  }
}

const associate = await evmSend(wallet, (bound) => bound.associate({ gasLimit: 1_500_000 }));
console.log("associate", associate.status);

const funder = sdk.Client.forTestnet();
funder.setOperator(sdk.AccountId.fromString(FUNDER), sdk.PrivateKey.fromStringECDSA(funderKey));
const beforeFund = await tokenBalance(contractId);
const fundTx = await new sdk.TransferTransaction()
  .addTokenTransfer(TOKEN, FUNDER, -FUND)
  .addTokenTransfer(TOKEN, contractId, FUND)
  .setTransactionMemo(`qv:pass-fund:${Date.now()}`)
  .setMaxTransactionFee(new sdk.Hbar(2))
  .execute(funder);
let fundStatus = "UNKNOWN";
try {
  const receipt = await fundTx.getReceipt(funder);
  fundStatus = receipt.status.toString();
} catch (error) {
  fundStatus = error?.status?.toString?.() ?? String(error?.message ?? error);
}
console.log("fund", fundStatus);
if (fundStatus !== "SUCCESS") throw new Error(`fund ${fundStatus}`);
const afterFund = await waitBalance(contractId, (value) => value >= beforeFund + FUND);

const drainTx = await new sdk.TransferTransaction()
  .addTokenTransfer(TOKEN, contractId, -AMOUNT)
  .addTokenTransfer(TOKEN, OPERATOR, AMOUNT)
  .setTransactionMemo(`qv:pass-drain:${Date.now()}`)
  .setMaxTransactionFee(new sdk.Hbar(2))
  .execute(client);
let drainStatus = "UNKNOWN";
try {
  const receipt = await drainTx.getReceipt(client);
  drainStatus = receipt.status.toString();
} catch (error) {
  drainStatus = error?.status?.toString?.() ?? String(error?.message ?? error);
}
console.log("drain", drainStatus);
const afterDrain = await tokenBalance(contractId);
if (drainStatus === "SUCCESS" || afterDrain < afterFund) {
  throw new Error(`Operator pulled the pass. status=${drainStatus} balance=${afterDrain}`);
}

const claimerSdk = sdk.Client.forTestnet();
claimerSdk.setOperator(sdk.AccountId.fromString(CLAIMER), sdk.PrivateKey.fromStringECDSA(claimerKey));
try {
  const assoc = await new sdk.TokenAssociateTransaction()
    .setAccountId(CLAIMER)
    .setTokenIds([TOKEN])
    .setMaxTransactionFee(new sdk.Hbar(2))
    .execute(claimerSdk);
  const assocReceipt = await assoc.getReceipt(claimerSdk);
  console.log("claimer associate", assocReceipt.status.toString());
} catch (error) {
  console.log("claimer associate", error?.status?.toString?.() ?? String(error?.message ?? error).slice(0, 120));
}

const seed = crypto.getRandomValues(new Uint8Array(32));
const keys = ml_dsa65.keygen(seed);
const message = passMessage(CLAIMER, CLAIMER_EVM, AMOUNT);
const signature = ml_dsa65.sign(utf8(message), keys.secretKey);
if (!ml_dsa65.verify(signature, utf8(message), keys.publicKey)) throw new Error("Local ML-DSA verify failed.");
const sigHash = "0x" + Buffer.from(keccak_256(signature)).toString("hex");
const claimerWallet = new Wallet(claimerKey, provider);
const beforeClaim = await tokenBalance(CLAIMER);
const claim = await evmSend(claimerWallet, (bound) => bound.claim(sigHash, { gasLimit: 1_500_000 }));
console.log("claim", claim.status, claim.hash);
if (!claim.ok) throw new Error(`claim failed ${claim.status}`);
const claimerAfter = await waitBalance(CLAIMER, (value) => value >= beforeClaim + AMOUNT);
const left = await waitBalance(contractId, (value) => value <= afterFund - AMOUNT);
const again = await evmSend(claimerWallet, (bound) => bound.claim(sigHash, { gasLimit: 1_500_000 }));
console.log("replay", again.status);
if (again.ok) throw new Error("Second claim succeeded.");

const note = JSON.stringify({
  v: "q-vitrn/pass@1",
  contract: contractId,
  token: TOKEN,
  amount: AMOUNT,
  claimer: CLAIMER,
  sigHash: sigHash.slice(2),
  onChainMldsa: false,
  classicalDrain: drainStatus,
});
const topicTx = await new sdk.TopicMessageSubmitTransaction()
  .setTopicId(TOPIC)
  .setMessage(note)
  .setMaxTransactionFee(new sdk.Hbar(2))
  .execute(client);
let topicStatus = "UNKNOWN";
let sequence = "";
try {
  const receipt = await topicTx.getReceipt(client);
  topicStatus = receipt.status.toString();
  sequence = receipt.topicSequenceNumber?.toString?.() ?? "";
} catch (error) {
  topicStatus = error?.status?.toString?.() ?? String(error?.message ?? error);
}
if (topicStatus !== "SUCCESS") throw new Error(`topic ${topicStatus}`);

const report = {
  v: "q-vitrn/pass@1",
  deployed: true,
  honesty:
    "No withdraw. One claim per address. The contract stores keccak256 of an ML-DSA-65 signature and does not verify it. The signature below does verify. Hedera accounts stay classical.",
  contractId,
  contractEvm,
  adminRotate: adminStatus,
  token: TOKEN,
  claimAmount: AMOUNT,
  funded: FUND,
  fundTx: fundTx.transactionId.toString(),
  claimsLeftAtDeploy: Math.floor((left < 0 ? 0 : left) / AMOUNT),
  classicalDrain: { tx: drainTx.transactionId.toString(), status: drainStatus, balanceAfter: afterDrain },
  demo: {
    accountId: CLAIMER,
    evm: CLAIMER_EVM,
    sigHash: sigHash.slice(2),
    status: claim.status,
    tx: claim.hash,
    balanceAfter: claimerAfter,
    message,
    pk: toHex(keys.publicKey),
    sig: toHex(signature),
  },
  replay: { status: again.status, tx: again.hash },
  topic: TOPIC,
  sequence,
  onChainMldsa: false,
  baseLayerPostQuantum: false,
};
writeFileSync(new URL("../public/papers/service-pass.json", import.meta.url), JSON.stringify(report, null, 2));
console.log(
  JSON.stringify(
    {
      contractId,
      sequence,
      drain: drainStatus,
      claim: claim.status,
      replay: again.status,
      claimerAfter,
      left,
    },
    null,
    2,
  ),
);
client.close();
funder.close();
claimerSdk.close();
