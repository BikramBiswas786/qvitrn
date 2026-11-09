/**
 * Deploy PQSpendGate (additive) and open the onboarding/spend side topic.
 * HEDERA_OPERATOR_KEY (env only) deploys; the operator becomes the gate's desk.
 * SOLC_PATH may point at a solc 0.8.28 package outside the repo.
 * Writes public/papers/spend-gate.json (ids only, no keys).
 */
import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
const require = createRequire(new URL("../package.json", import.meta.url));
const sdk = require("@hiero-ledger/sdk");
const { ContractFactory, JsonRpcProvider, Wallet } = require("ethers");
const solc = createRequire(process.env.SOLC_PATH ?? new URL("../package.json", import.meta.url))("solc");

const OPERATOR = "0.0.10015230";
const OPERATOR_EVM = "0x620b69e63699edf397146d1306e38fc9f289f981";
const TOKEN_EVM = "0x" + (11345194).toString(16).padStart(40, "0");
const MAX_PER_SPEND = 5n;
const MAX_PER_DAY = 60n;
const rawKey = (process.env.HEDERA_OPERATOR_KEY ?? "").replace(/^0x/, "").trim();
const key = rawKey.length > 64 ? rawKey.slice(-64) : rawKey;
if (!/^[0-9a-fA-F]{64}$/.test(key)) throw new Error("HEDERA_OPERATOR_KEY is missing.");

const source = readFileSync(new URL("../contracts/PQSpendGate.sol", import.meta.url), "utf8");
const out = JSON.parse(
  solc.compile(
    JSON.stringify({
      language: "Solidity",
      sources: { "PQSpendGate.sol": { content: source } },
      settings: { evmVersion: "paris", optimizer: { enabled: true, runs: 200 }, outputSelection: { "*": { "*": ["abi", "evm.bytecode.object"] } } },
    }),
  ),
);
const errs = (out.errors ?? []).filter((e) => e.severity === "error");
if (errs.length) throw new Error(errs.map((e) => e.formattedMessage).join("\n"));
const c = out.contracts["PQSpendGate.sol"].PQSpendGate;
writeFileSync(new URL("../contracts/PQSpendGate.abi.json", import.meta.url), JSON.stringify(c.abi, null, 1) + "\n");

const wallet = new Wallet(key, new JsonRpcProvider("https://testnet.hashio.io/api", 296, { staticNetwork: true }));
const factory = new ContractFactory(c.abi, "0x" + c.evm.bytecode.object, wallet);
const deployed = await factory.deploy(TOKEN_EVM, OPERATOR_EVM, MAX_PER_SPEND, MAX_PER_DAY, { gasLimit: 1_500_000 });
const rc = await deployed.deploymentTransaction().wait();
if (rc?.status !== 1) throw new Error("deploy failed");
const contractEvm = (await deployed.getAddress()).toLowerCase();
let contractId = "";
for (let i = 0; i < 15 && !contractId; i++) {
  await new Promise((r) => setTimeout(r, 2000));
  const m = await fetch(`https://testnet.mirrornode.hedera.com/api/v1/contracts/${contractEvm}`).then((r) => r.json());
  contractId = m.contract_id ?? "";
}
console.log("gate", contractId, contractEvm, rc.hash);
const assoc = await (await wallet.sendTransaction({ to: contractEvm, data: "0x" + Buffer.from(require("ethers").id("associate()").slice(2, 10), "hex").toString("hex"), gasLimit: 1_000_000 })).wait();
console.log("associate", assoc?.status);
const SEED = Number(process.env.GATE_SEED_QVUSD ?? 6000);
let seedTx = "";
if (SEED > 0) {
  const c0 = sdk.Client.forTestnet().setOperator(OPERATOR, sdk.PrivateKey.fromStringECDSA(key));
  const t = await new sdk.TransferTransaction().addTokenTransfer("0.0.11345194", OPERATOR, -SEED).addTokenTransfer("0.0.11345194", contractId, SEED).setTransactionMemo("qvitrn/gate seed").execute(c0);
  await t.getReceipt(c0);
  seedTx = t.transactionId.toString();
  console.log("seeded", SEED, seedTx);
}

const client = sdk.Client.forTestnet().setOperator(OPERATOR, sdk.PrivateKey.fromStringECDSA(key));
let topicId = process.env.ONBOARD_TOPIC_ID ?? "";
let topicTx = "";
if (!topicId) {
  const t = await new sdk.TopicCreateTransaction()
    .setTopicMemo("Q-VITRN onboarding, spend receipts and stress runs (side topic, not the main topic)")
    .setSubmitKey(sdk.PrivateKey.fromStringECDSA(key).publicKey)
    .execute(client);
  const tr = await t.getReceipt(client);
  topicId = tr.topicId.toString();
  topicTx = t.transactionId.toString();
}
console.log("topic", topicId);
writeFileSync(
  new URL("../public/papers/spend-gate.json", import.meta.url),
  JSON.stringify(
    {
      v: "q-vitrn/spend-gate@1",
      contractId,
      contractEvm,
      deployTx: rc.hash,
      seedQvusd: SEED,
      seedTx,
      superseded: [{ contractId: "0.0.11380092", contractEvm: "0x082974f87ae893016df1c1974bfdbcea18088b55", why: "allowance design; an HTS approve from a new wallet costs about 0.8M gas, so it was replaced by contract-held credit before any user used it" }],
      desk: OPERATOR_EVM,
      treasury: OPERATOR,
      token: "0.0.11345194",
      maxPerSpend: Number(MAX_PER_SPEND),
      maxPerDay: Number(MAX_PER_DAY),
      admin: "none (deployed without an admin key; no withdraw, no mint)",
      onboardTopic: topicId,
      onboardTopicTx: topicTx,
      onChainMldsa: false,
      honesty:
        "The contract enforces the bound key hash, nonce, replay, per-spend and per-day caps and the user's own allowance. It cannot verify ML-DSA-65. The desk verifies the lattice signature off-chain before it calls spend; the signature hash is in the Spent event and the receipt is anchored on the side topic.",
    },
    null,
    2,
  ) + "\n",
);
process.exit(0);
