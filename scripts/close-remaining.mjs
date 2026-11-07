// Runs three testnet actions. Keys stay in the environment.
// STAGE1_EXECUTE=1 is required.
import { createHash } from "node:crypto";
import {
  AccountCreateTransaction,
  AccountId,
  Client,
  Hbar,
  KeyList,
  PrivateKey,
  PublicKey,
  TokenId,
  TopicId,
  TopicMessageSubmitTransaction,
  TransactionId,
  TransferTransaction,
} from "@hiero-ledger/sdk";

if (process.env.STAGE1_EXECUTE !== "1") {
  console.error("refusing");
  process.exit(1);
}

function keyFrom(name) {
  const hex = (process.env[name] ?? "").replace(/^0x/, "");
  if (!/^[0-9a-fA-F]{64}$/.test(hex)) throw new Error(`missing ${name}`);
  return PrivateKey.fromStringECDSA(hex);
}

function sha384Text(value) {
  return createHash("sha384").update(value).digest("hex");
}

function merklePair(left, right) {
  const [a, b] = left < right ? [left, right] : [right, left];
  return sha384Text(`q-vitrn/merkle@1\n${a}\n${b}`);
}

const TOKEN = "0.0.11345194";
const TOPIC = "0.0.11345042";
const OPERATOR = "0.0.10015230";
const FUNDER = "0.0.10729772";
const SENDER = "0.0.10721162";
const RECEIVER = "0.0.10728892";
const OUTSIDE = "039676f40fa7228e775dc7da9b631a6b798a1aa6ac3198988c09e80db86e013387";

const operatorKey = keyFrom("HEDERA_OPERATOR_KEY");
const funderKey = keyFrom("FUNDER_KEY");
const senderKey = keyFrom("SENDER_KEY");

function clientFor(id, key) {
  const client = Client.forTestnet();
  client.setOperator(AccountId.fromString(id), key);
  client.setMaxTransactionFee(new Hbar(5));
  return client;
}

async function anchor(client, note) {
  const tx = await new TopicMessageSubmitTransaction().setTopicId(TopicId.fromString(TOPIC)).setMessage(note).execute(client);
  const receipt = await tx.getReceipt(client);
  if (receipt.status.toString() !== "SUCCESS") throw new Error(receipt.status.toString());
  return { sequence: receipt.topicSequenceNumber?.toString() ?? null, id: tx.transactionId.toString() };
}

const operator = clientFor(OPERATOR, operatorKey);
const report = {};
try {
  const funder = clientFor(FUNDER, funderKey);
  let funded = "";
  try {
    const fund = await new TransferTransaction()
      .addTokenTransfer(TokenId.fromString(TOKEN), AccountId.fromString(FUNDER), -1)
      .addTokenTransfer(TokenId.fromString(TOKEN), AccountId.fromString(SENDER), 1)
      .execute(funder);
    const fundReceipt = await fund.getReceipt(funder);
    if (fundReceipt.status.toString() !== "SUCCESS") throw new Error(fundReceipt.status.toString());
    funded = fund.transactionId.toString();
  } finally {
    funder.close();
  }

  const naked = Client.forTestnet();
  let sent = "";
  try {
    const frozen = new TransferTransaction()
      .addTokenTransfer(TokenId.fromString(TOKEN), AccountId.fromString(SENDER), -1)
      .addTokenTransfer(TokenId.fromString(TOKEN), AccountId.fromString(RECEIVER), 1)
      .setTransactionId(TransactionId.generate(AccountId.fromString(SENDER)))
      .setMaxTransactionFee(new Hbar(2));
    await frozen.freezeWith(naked);
    await frozen.sign(senderKey);
    const moved = await frozen.execute(naked);
    const movedReceipt = await moved.getReceipt(naked);
    if (movedReceipt.status.toString() !== "SUCCESS") throw new Error(movedReceipt.status.toString());
    sent = moved.transactionId.toString();
  } finally {
    naked.close();
  }
  report.relay = { funded, sent, ...(await anchor(operator, JSON.stringify({
    v: "q-vitrn/stage@2",
    stage: 7,
    path: "relay-submit",
    from: SENDER,
    to: RECEIVER,
    amount: 1,
    transfer: sent,
    operatorSignedTransfer: false,
  }))) };

  const keptA = sha384Text("kept-a");
  const keptB = sha384Text("kept-b");
  const leaf = sha384Text("omitted-leaf-stage10");
  const root = merklePair(keptA, keptB);
  const included = leaf === root;
  report.omission = {
    leaf,
    root,
    included,
    bondMoved: false,
    ...(await anchor(operator, JSON.stringify({
      v: "q-vitrn/stage@2",
      stage: 10,
      path: "omitted-leaf",
      leaf,
      root,
      included,
      bondMoved: false,
    }))),
  };

  const list = new KeyList([operatorKey.publicKey, PublicKey.fromStringECDSA(OUTSIDE)], 2);
  const created = await new AccountCreateTransaction().setKey(list).setInitialBalance(new Hbar(1)).execute(operator);
  const createdReceipt = await created.getReceipt(operator);
  if (createdReceipt.status.toString() !== "SUCCESS" || !createdReceipt.accountId) {
    throw new Error(createdReceipt.status.toString());
  }
  const cage = createdReceipt.accountId.toString();
  let solo = "not-run";
  try {
    const steal = await new TransferTransaction()
      .addHbarTransfer(AccountId.fromString(cage), new Hbar(-1))
      .addHbarTransfer(AccountId.fromString(OPERATOR), new Hbar(1))
      .execute(operator);
    const stealReceipt = await steal.getReceipt(operator);
    solo = stealReceipt.status.toString();
  } catch (err) {
    solo = err instanceof Error ? err.message.slice(0, 180) : "refused";
  }
  report.cage = {
    account: cage,
    outside: "0.0.11132244",
    solo,
    ...(await anchor(operator, JSON.stringify({
      v: "q-vitrn/stage@2",
      stage: 9,
      path: "outside-key",
      account: cage,
      outside: "0.0.11132244",
      threshold: 2,
      solo,
    }))),
  };
  console.log(JSON.stringify(report));
} finally {
  operator.close();
}
