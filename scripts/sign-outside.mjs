// Signs with a key passed in the environment. The key is not written here.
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
const OPERATOR = "0.0.10015230";
const WALLET = "0.0.11132244";
const RECEIVER = "0.0.10728892";
const CAGE = "0.0.11356894";

const walletKey = keyFrom("WALLET_KEY");
const operatorKey = keyFrom("HEDERA_OPERATOR_KEY");

const wallet = Client.forTestnet();
wallet.setOperator(AccountId.fromString(WALLET), walletKey);
wallet.setMaxTransactionFee(new Hbar(2));
let sent = "";
try {
  const tx = await new TransferTransaction()
    .addTokenTransfer(TokenId.fromString(TOKEN), AccountId.fromString(WALLET), -1)
    .addTokenTransfer(TokenId.fromString(TOKEN), AccountId.fromString(RECEIVER), 1)
    .execute(wallet);
  const receipt = await tx.getReceipt(wallet);
  if (receipt.status.toString() !== "SUCCESS") throw new Error(receipt.status.toString());
  sent = tx.transactionId.toString();
} finally {
  wallet.close();
}

const operator = Client.forTestnet();
operator.setOperator(AccountId.fromString(OPERATOR), operatorKey);
operator.setMaxTransactionFee(new Hbar(2));
try {
  const release = new TransferTransaction()
    .addHbarTransfer(AccountId.fromString(CAGE), new Hbar(-1))
    .addHbarTransfer(AccountId.fromString(WALLET), new Hbar(1));
  await release.freezeWith(operator);
  await release.sign(walletKey);
  const moved = await release.execute(operator);
  const movedReceipt = await moved.getReceipt(operator);
  if (movedReceipt.status.toString() !== "SUCCESS") throw new Error(movedReceipt.status.toString());
  const note = JSON.stringify({
    v: "q-vitrn/stage@2",
    stage: 9,
    path: "seed-supplied",
    transfer: sent,
    release: moved.transactionId.toString(),
    from: WALLET,
    deskHoldsKey: true,
  });
  const anchored = await new TopicMessageSubmitTransaction().setTopicId(TopicId.fromString(TOPIC)).setMessage(note).execute(operator);
  const anchorReceipt = await anchored.getReceipt(operator);
  console.log(JSON.stringify({
    sent,
    release: moved.transactionId.toString(),
    sequence: anchorReceipt.topicSequenceNumber?.toString() ?? null,
  }));
} finally {
  operator.close();
}
