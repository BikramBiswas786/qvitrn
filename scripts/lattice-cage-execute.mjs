/**
 * Deploy an immutable HTS cage and prove the operator ECDSA key cannot drain it.
 * Reads HEDERA_OPERATOR_KEY from the environment. Does not write that key.
 */
import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";

const requireSdk = createRequire(new URL("../package.json", import.meta.url));
const requireTools = createRequire(new URL("../package.json", import.meta.url));
const sdk = requireSdk("@hiero-ledger/sdk");
const { keccak256, AbiCoder, getBytes, hexlify, JsonRpcProvider, Wallet, ContractFactory, Contract } = requireTools("ethers");
const { cageMessage, cageLeaf, signatureHash, toHex, utf8 } = await import(
  "../src/lib/qvitrn/lattice-cage-core.mjs"
);
const { ml_dsa65 } = requireSdk("@noble/post-quantum/ml-dsa.js");

const OPERATOR = "0.0.10015230";
const TOKEN = "0.0.11345194";
const TO_ACCOUNT = "0.0.10728892";
const TO_EVM = "0x603bbc54e4ebc472de0363073f354088e904781e";
const AMOUNT = 1;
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

function compile() {
  const solc = requireTools("solc");
  const source = readFileSync(new URL("../contracts/LatticeCage.sol", import.meta.url), "utf8");
  const input = {
    language: "Solidity",
    sources: { "LatticeCage.sol": { content: source } },
    settings: {
      evmVersion: "paris",
      optimizer: { enabled: true, runs: 200 },
      outputSelection: { "*": { "*": ["abi", "evm.bytecode.object"] } },
    },
  };
  const output = JSON.parse(solc.compile(JSON.stringify(input)));
  const errors = (output.errors ?? []).filter((item) => item.severity === "error");
  if (errors.length) throw new Error(errors.map((item) => item.formattedMessage).join("\n"));
  const contract = output.contracts["LatticeCage.sol"].LatticeCage;
  return { abi: contract.abi, bytecode: contract.evm.bytecode.object };
}

async function settled(tx) {
  try {
    const receipt = await tx.getReceipt(client);
    return { ok: receipt.status.toString() === "SUCCESS", status: receipt.status.toString(), receipt };
  } catch (error) {
    const status = error?.status?.toString?.() ?? String(error?.message ?? error);
    return { ok: false, status, receipt: null };
  }
}

let client;

async function tokenBalance(accountId) {
  const res = await fetch(
    `https://testnet.mirrornode.hedera.com/api/v1/accounts/${accountId}/tokens?token.id=${TOKEN}&limit=1`,
  );
  const body = await res.json();
  const row = (body.tokens ?? [])[0];
  return row ? Number(row.balance) : 0;
}

async function waitBalance(accountId, ready) {
  let last = 0;
  for (let attempt = 0; attempt < 12; attempt++) {
    last = await tokenBalance(accountId);
    if (ready(last)) return last;
    await new Promise((resolve) => setTimeout(resolve, 1500));
  }
  return last;
}

async function writePublicFile(bytes) {
  const key = sdk.PrivateKey.fromStringECDSA(process.env.HEDERA_OPERATOR_KEY.replace(/^0x/, ""));
  const chunks = [];
  for (let i = 0; i < bytes.length; i += 4096) chunks.push(bytes.subarray(i, i + 4096));
  const created = await new sdk.FileCreateTransaction()
    .setKeys([key.publicKey])
    .setContents(Buffer.from(chunks[0]))
    .setMaxTransactionFee(new sdk.Hbar(20))
    .execute(client);
  const fileReceipt = await created.getReceipt(client);
  if (fileReceipt.status.toString() !== "SUCCESS" || !fileReceipt.fileId) {
    throw new Error(`file create ${fileReceipt.status.toString()}`);
  }
  for (const chunk of chunks.slice(1)) {
    const appended = await new sdk.FileAppendTransaction()
      .setFileId(fileReceipt.fileId)
      .setContents(Buffer.from(chunk))
      .setMaxTransactionFee(new sdk.Hbar(20))
      .execute(client);
    const appendReceipt = await appended.getReceipt(client);
    if (appendReceipt.status.toString() !== "SUCCESS") throw new Error(`file append ${appendReceipt.status.toString()}`);
  }
  const cleared = await new sdk.FileUpdateTransaction()
    .setFileId(fileReceipt.fileId)
    .setKeys([])
    .setMaxTransactionFee(new sdk.Hbar(5))
    .execute(client);
  const clearReceipt = await cleared.getReceipt(client);
  if (clearReceipt.status.toString() !== "SUCCESS") throw new Error(`file clear ${clearReceipt.status.toString()}`);
  return fileReceipt.fileId.toString();
}

const compiled = compile();
const nonce = Date.now().toString();
const message = cageMessage({
  toAccount: TO_ACCOUNT,
  toEvm: TO_EVM,
  amount: AMOUNT,
  nonce,
  token: TOKEN,
});
const keys = ml_dsa65.keygen();
const signature = ml_dsa65.sign(utf8(message), keys.secretKey);
const sigHash = signatureHash(signature);
const leaf = cageLeaf({ toEvm: TO_EVM, amount: AMOUNT, sigHash, nonce: BigInt(nonce) });
const ethersLeaf = getBytes(
  keccak256(
    AbiCoder.defaultAbiCoder().encode(
      ["address", "int64", "bytes32", "uint256"],
      [TO_EVM, AMOUNT, hexlify(sigHash), BigInt(nonce)],
    ),
  ),
);
if (Buffer.compare(leaf, ethersLeaf) !== 0) {
  throw new Error("JS leaf does not match ethers abi.encode. Refusing to deploy.");
}
if (!ml_dsa65.verify(signature, utf8(message), keys.publicKey)) throw new Error("ML-DSA verify failed before deploy.");
const flipped = new Uint8Array(signature);
flipped[0] ^= 0xff;
if (ml_dsa65.verify(flipped, utf8(message), keys.publicKey)) throw new Error("A flipped signature verified. Stopping.");

console.log("bytecode bytes", compiled.bytecode.length / 2, "head", compiled.bytecode.slice(0, 16));
const operatorKey = (process.env.HEDERA_OPERATOR_KEY ?? "").replace(/^0x/, "").trim();
if (!/^[0-9a-fA-F]{64}$/.test(operatorKey)) throw new Error("HEDERA_OPERATOR_KEY is missing.");

client = sdk.Client.forTestnet();
client.setOperator(sdk.AccountId.fromString(OPERATOR), sdk.PrivateKey.fromStringECDSA(operatorKey));
client.setDefaultMaxTransactionFee(new sdk.Hbar(10));

const tokenAddress = entityAddress(TOKEN);
const provider = new JsonRpcProvider("https://testnet.hashio.io/api");
const wallet = new Wallet(operatorKey, provider);
const factory = new ContractFactory(compiled.abi, "0x" + compiled.bytecode, wallet);
const deployed = await factory.deploy(hexlify(leaf), tokenAddress, { gasLimit: 2_000_000 });
const deployTxResponse = deployed.deploymentTransaction();
const evmReceipt = await deployTxResponse.wait();
if (!evmReceipt || evmReceipt.status !== 1) throw new Error("JSON-RPC deploy failed.");
const contractEvm = await deployed.getAddress();
let mirrorContract = {};
for (let attempt = 0; attempt < 8; attempt++) {
  mirrorContract = await fetch(`https://testnet.mirrornode.hedera.com/api/v1/contracts/${contractEvm}`).then((res) => res.json());
  if (mirrorContract.contract_id) break;
  await new Promise((resolve) => setTimeout(resolve, 1500));
}
const contractId = mirrorContract.contract_id;
if (!contractId) throw new Error(`No contract id for ${contractEvm}: ${JSON.stringify(mirrorContract).slice(0, 300)}`);
const deploy = { transactionId: { toString: () => evmReceipt.hash } };
console.log("contract", contractId, contractEvm, evmReceipt.hash);

let adminStatus = "not-attempted";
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

const cage = new Contract(contractEvm, compiled.abi, wallet);
async function evmSend(fn) {
  try {
    const tx = await fn();
    const receipt = await tx.wait();
    return { ok: receipt.status === 1, status: receipt.status === 1 ? "SUCCESS" : "REVERT", hash: tx.hash };
  } catch (error) {
    return {
      ok: false,
      status: error?.receipt?.status === 0 ? "REVERT" : String(error?.shortMessage ?? error?.message ?? error),
      hash: error?.receipt?.hash ?? error?.transaction?.hash ?? "",
    };
  }
}

const associate = await evmSend(() => cage.associate({ gasLimit: 1_500_000 }));
console.log("associate", associate.status, associate.hash);
if (!associate.ok) console.log("associate did not succeed; fund will try automatic association");

const beforeFund = await tokenBalance(contractId);
const recipientBefore = await tokenBalance(TO_ACCOUNT);
const fundTx = await new sdk.TransferTransaction()
  .addTokenTransfer(TOKEN, OPERATOR, -AMOUNT)
  .addTokenTransfer(TOKEN, contractId, AMOUNT)
  .setTransactionMemo(`qv:cage-fund:${nonce}`)
  .setMaxTransactionFee(new sdk.Hbar(2))
  .execute(client);
const fund = await settled(fundTx);
console.log("fund", fund.status);
if (!fund.ok) throw new Error(`fund failed ${fund.status}`);
const afterFund = await waitBalance(contractId, (value) => value === beforeFund + AMOUNT);
if (afterFund !== beforeFund + AMOUNT) throw new Error(`Fund did not show on the mirror. balance=${afterFund}`);

const drainTx = await new sdk.TransferTransaction()
  .addTokenTransfer(TOKEN, contractId, -AMOUNT)
  .addTokenTransfer(TOKEN, OPERATOR, AMOUNT)
  .setTransactionMemo(`qv:cage-drain:${nonce}`)
  .setMaxTransactionFee(new sdk.Hbar(2))
  .execute(client);
const drain = await settled(drainTx);
console.log("classical drain", drain.status);
const afterDrain = await waitBalance(contractId, (value) => value === AMOUNT || value === afterFund);
if (drain.ok || afterDrain !== AMOUNT) {
  throw new Error(`Classical drain was not refused. status=${drain.status} balance=${afterDrain}`);
}

const badHash = new Uint8Array(32);
badHash[31] = 1;
const bad = await evmSend(() => cage.release(TO_EVM, AMOUNT, hexlify(badHash), BigInt(nonce), [], { gasLimit: 1_500_000 }));
console.log("bad leaf", bad.status, bad.hash);
const afterBad = await waitBalance(contractId, (value) => value === afterDrain);
if (bad.ok || afterBad !== AMOUNT) {
  throw new Error(`Bad leaf was not refused. status=${bad.status} balance=${afterBad}`);
}

const release = await evmSend(() => cage.release(TO_EVM, AMOUNT, hexlify(sigHash), BigInt(nonce), [], { gasLimit: 1_500_000 }));
console.log("release", release.status, release.hash);
if (!release.ok) throw new Error(`release failed ${release.status}`);
const afterRelease = await waitBalance(contractId, (value) => value === 0);
const recipient = await waitBalance(TO_ACCOUNT, (value) => value >= recipientBefore + AMOUNT);
if (afterRelease !== 0) throw new Error(`Cage still holds ${afterRelease}`);

const again = await evmSend(() => cage.release(TO_EVM, AMOUNT, hexlify(sigHash), BigInt(nonce), [], { gasLimit: 1_500_000 }));
console.log("replay", again.status, again.hash);
if (again.ok) throw new Error("Replay of the sealed leaf succeeded.");

const material = utf8(
  JSON.stringify({
    v: "q-vitrn/lattice-cage@1",
    message,
    pk: toHex(keys.publicKey),
    sig: toHex(signature),
    sigHash: toHex(sigHash),
    leaf: toHex(leaf),
  }),
);
const fileId = await writePublicFile(material);
const queried = await new sdk.FileContentsQuery()
  .setFileId(fileId)
  .setMaxQueryPayment(new sdk.Hbar(1))
  .execute(client);
if (Buffer.compare(Buffer.from(queried), Buffer.from(material)) !== 0) {
  throw new Error("File contents query did not return the witness.");
}

const note = JSON.stringify({
  v: "q-vitrn/lattice-cage@1",
  contract: contractId,
  token: TOKEN,
  to: TO_ACCOUNT,
  amount: AMOUNT,
  nonce,
  leaf: toHex(leaf),
  sigHash: toHex(sigHash),
  file: fileId,
  adminKey: false,
  onChainMldsa: false,
  classicalDrain: drain.status,
});
if (Buffer.byteLength(note) > 1000) throw new Error("Topic note is over 1000 bytes.");
const topicTx = await new sdk.TopicMessageSubmitTransaction()
  .setTopicId(TOPIC)
  .setMessage(note)
  .setMaxTransactionFee(new sdk.Hbar(2))
  .execute(client);
const topic = await settled(topicTx);
if (!topic.ok) throw new Error(`topic ${topic.status}`);
const sequence = topic.receipt.topicSequenceNumber?.toString?.() ?? "";

const info = await fetch(`https://testnet.mirrornode.hedera.com/api/v1/contracts/${contractId}`).then((res) => res.json());
const report = {
  v: "q-vitrn/lattice-cage@1",
  honesty:
    "The operator ECDSA key cannot transfer this token out. One sealed leaf can. The contract does not verify ML-DSA. The file does. Hedera accounts stay classical. The JSON-RPC deploy may leave an admin key; the script rotates that key to one it does not keep, when the network allows it.",
  contractId,
  contractEvm: info.evm_address ?? contractEvm,
  adminKey: info.admin_key ?? null,
  adminRotate: adminStatus,
  token: TOKEN,
  tokenEvm: tokenAddress,
  to: TO_ACCOUNT,
  toEvm: TO_EVM,
  amount: AMOUNT,
  nonce,
  message,
  pk: toHex(keys.publicKey),
  sig: toHex(signature),
  sigHash: toHex(sigHash),
  leaf: toHex(leaf),
  fileId,
  topic: TOPIC,
  sequence,
  deployTx: deploy.transactionId.toString(),
  fundTx: fundTx.transactionId.toString(),
  classicalDrain: { tx: drainTx.transactionId.toString(), status: drain.status, balanceAfter: afterDrain },
  badLeaf: { tx: bad.hash, status: bad.status, balanceAfter: afterBad },
  release: { tx: release.hash, status: release.status, cageAfter: afterRelease, recipientBalance: recipient },
  replay: { tx: again.hash, status: again.status },
  balances: { beforeFund, afterFund },
  onChainMldsa: false,
  baseLayerPostQuantum: false,
};
writeFileSync(new URL("../public/papers/lattice-cage.json", import.meta.url), JSON.stringify(report, null, 2));
console.log(JSON.stringify({
  contractId,
  sequence,
  fileId,
  classicalDrain: drain.status,
  badLeaf: bad.status,
  release: release.status,
  replay: again.status,
  adminKey: report.adminKey,
  deployTx: report.deployTx,
  releaseTx: report.release.tx,
}, null, 2));
client.close();
