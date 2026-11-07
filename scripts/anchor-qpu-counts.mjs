import { createHash } from "node:crypto";
import {
  AccountId,
  Client,
  Hbar,
  PrivateKey,
  TopicId,
  TopicMessageSubmitTransaction,
} from "@hiero-ledger/sdk";

if (process.env.ANCHOR_QPU !== "1") {
  console.error("refusing to anchor");
  process.exit(1);
}

const counts = { "00": 53, "10": 2, "11": 45 };
const jobId = "dbnipo0ou4as73b4ll9g";
const canonical = ["q-vitrn/qpu@1", jobId, "Completed", JSON.stringify(counts)].join("\n");
const sha384 = createHash("sha384").update(canonical).digest("hex");
const note = JSON.stringify({
  v: "q-vitrn/stage@1",
  stage: 3,
  path: "ibm-counts",
  jobId,
  backend: "ibm_fez",
  status: "Completed",
  shots: 100,
  counts,
  sha384,
  provesHardware: false,
});
const hex = (process.env.HEDERA_OPERATOR_KEY ?? "").replace(/^0x/, "").trim();
if (!hex) {
  console.error("missing operator key");
  process.exit(1);
}
const client = Client.forTestnet();
client.setOperator(AccountId.fromString("0.0.10015230"), PrivateKey.fromStringECDSA(hex));
client.setMaxTransactionFee(new Hbar(2));
try {
  const tx = await new TopicMessageSubmitTransaction()
    .setTopicId(TopicId.fromString("0.0.11345042"))
    .setMessage(note)
    .execute(client);
  const receipt = await tx.getReceipt(client);
  console.log(
    JSON.stringify({
      ok: receipt.status.toString() === "SUCCESS",
      sequence: receipt.topicSequenceNumber?.toString() ?? null,
      sha384,
      tx: tx.transactionId.toString(),
    }),
  );
} finally {
  client.close();
}
