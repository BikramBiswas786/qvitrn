// A test account signs one QVUSD transfer. The key stays in the environment.
// This is not an external wallet. STAGE1_EXECUTE must be 1.
import {
  AccountId,
  Client,
  Hbar,
  PrivateKey,
  TokenId,
  TopicId,
  TopicMessageSubmitTransaction,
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

const TOKEN = "0.0.11345194";
const TOPIC = "0.0.11345042";
const FUNDER = "0.0.10729772";
const SENDER = "0.0.10721162";
const RECEIVER = "0.0.10728892";

const funderKey = keyFrom("FUNDER_KEY");
const senderKey = keyFrom("SENDER_KEY");
const operatorKey = keyFrom("HEDERA_OPERATOR_KEY");

async function transfer(payerId, payerKey, from, amount, to) {
  const client = Client.forTestnet();
  client.setOperator(AccountId.fromString(payerId), payerKey);
  client.setMaxTransactionFee(new Hbar(2));
  try {
    const tx = await new TransferTransaction()
      .addTokenTransfer(TokenId.fromString(TOKEN), AccountId.fromString(from), -amount)
      .addTokenTransfer(TokenId.fromString(TOKEN), AccountId.fromString(to), amount)
      .execute(client);
    const receipt = await tx.getReceipt(client);
    if (receipt.status.toString() !== "SUCCESS") throw new Error(receipt.status.toString());
    return tx.transactionId.toString();
  } finally {
    client.close();
  }
}

const funded = await transfer(FUNDER, funderKey, FUNDER, 1, SENDER);
const sent = await transfer(SENDER, senderKey, SENDER, 1, RECEIVER);

const operator = Client.forTestnet();
operator.setOperator(AccountId.fromString("0.0.10015230"), operatorKey);
operator.setMaxTransactionFee(new Hbar(2));
try {
  const note = JSON.stringify({
    v: "q-vitrn/stage@2",
    stage: 6,
    path: "desk-test-transfer",
    token: TOKEN,
    fund: funded,
    transfer: sent,
    from: SENDER,
    to: RECEIVER,
    amount: 1,
    externalWallet: false,
    signer: "desk-test-key",
  });
  const anchored = await new TopicMessageSubmitTransaction().setTopicId(TopicId.fromString(TOPIC)).setMessage(note).execute(operator);
  const receipt = await anchored.getReceipt(operator);
  console.log(JSON.stringify({ funded, sent, sequence: receipt.topicSequenceNumber?.toString() ?? null, anchor: anchored.transactionId.toString() }));
} finally {
  operator.close();
}
