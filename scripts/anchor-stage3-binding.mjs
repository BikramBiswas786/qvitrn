import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  AccountId,
  Client,
  Hbar,
  PrivateKey,
  TopicId,
  TopicMessageSubmitTransaction,
} from "@hiero-ledger/sdk";

if (process.env.ANCHOR_BINDING !== "1") {
  console.error("refusing to anchor");
  process.exit(1);
}

const bytes = readFileSync(new URL("../public/papers/stage3-binding.json", import.meta.url));
const sha384 = createHash("sha384").update(bytes).digest("hex");
const note = JSON.stringify({
  v: "q-vitrn/stage@2",
  stage: 3,
  path: "ibm-binding",
  priorSequence: 28,
  sha384,
  provesHardware: false,
  bitOrder: "qiskit get_counts, bit 0 rightmost. 10 versus 01 was not checked.",
  circuitHashOf: "sha384 of IBM params.pubs as sorted JSON",
});
if (Buffer.byteLength(note) > 1024) {
  console.error("message too long", Buffer.byteLength(note));
  process.exit(1);
}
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
      bytes: Buffer.byteLength(note),
      tx: tx.transactionId.toString(),
    }),
  );
} finally {
  client.close();
}
