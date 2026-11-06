import { Client, PrivateKey, TopicCreateTransaction, TopicMessageSubmitTransaction, AccountId } from "@hiero-ledger/sdk";

const operatorId = process.env.HEDERA_OPERATOR_ID;
const operatorKey = process.env.HEDERA_OPERATOR_KEY;
if (!operatorId || !operatorKey) {
  console.error("missing operator env");
  process.exit(1);
}

const client = Client.forTestnet();
client.setOperator(AccountId.fromString(operatorId), PrivateKey.fromStringECDSA(operatorKey.replace(/^0x/, "")));

const created = await new TopicCreateTransaction().setTopicMemo("q-vitrn/anchor@1").execute(client);
const receipt = await created.getReceipt(client);
const topicId = receipt.topicId?.toString() ?? "";
if (receipt.status.toString() !== "SUCCESS" || !topicId) {
  console.error("topic create failed", receipt.status.toString());
  process.exit(1);
}

const probe = JSON.stringify({
  v: "q-vitrn/anchor@1",
  alg: "ML-DSA-65",
  note: "topic-open",
});
const submitted = await new TopicMessageSubmitTransaction().setTopicId(topicId).setMessage(probe).execute(client);
const messageReceipt = await submitted.getReceipt(client);

console.log(
  JSON.stringify({
    topicId,
    createTx: created.transactionId.toString(),
    createStatus: receipt.status.toString(),
    probeTx: submitted.transactionId.toString(),
    probeStatus: messageReceipt.status.toString(),
    sequence: messageReceipt.topicSequenceNumber?.toString() ?? null,
  }),
);
client.close();
