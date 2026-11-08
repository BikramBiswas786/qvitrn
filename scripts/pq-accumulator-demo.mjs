import { createHash } from "node:crypto";
import { Client, AccountId, PrivateKey, Hbar, TopicMessageSubmitTransaction } from "@hiero-ledger/sdk";
const OPERATOR = "0.0.10015230";
const TOPIC = "0.0.11345042";
const opHex = (process.env.HEDERA_OPERATOR_KEY ?? "").replace(/^0x/, "").trim();
const sha384 = (b) => createHash("sha384").update(b).digest("hex");
const members = ["job-98", "migrate-demo", "custody-pack", "auction2-draw"];
const leaves = members.map((m) => sha384(Buffer.from(m, "utf8")));
// fold
let layer = leaves.map((h) => Buffer.from(h, "hex"));
while (layer.length > 1) {
  const next = [];
  for (let i = 0; i < layer.length; i += 2) {
    const left = layer[i];
    const right = i + 1 < layer.length ? layer[i + 1] : left;
    next.push(Buffer.from(sha384(Buffer.concat([left, right])), "hex"));
  }
  layer = next;
}
const rootHex = layer[0].toString("hex");
const client = Client.forTestnet();
client.setOperator(AccountId.fromString(OPERATOR), PrivateKey.fromStringECDSA(opHex));
client.setMaxTransactionFee(new Hbar(10));
const note = { v: "q-vitrn/pq-accumulator@1", mode: "merkle-sha384", n: members.length, rootHex, honesty: "pq-accumulator-merkle-sha384-prototype" };
const submit = await new TopicMessageSubmitTransaction().setTopicId(TOPIC).setMessage(JSON.stringify(note)).execute(client);
const receipt = await submit.getReceipt(client);
client.close();
console.log(JSON.stringify({
  label: "tested (desk-held test key)",
  mode: "merkle-sha384",
  n: members.length,
  rootHex,
  topicSequence: receipt.topicSequenceNumber?.toString() ?? null,
  topicTx: submit.transactionId.toString(),
  honesty: "Hash-based Merkle membership — PQ-friendly assumptions; not Ajtai libQ.",
}, null, 2));
