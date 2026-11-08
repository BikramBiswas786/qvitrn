import { createHash } from "node:crypto";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { Client, AccountId, PrivateKey, Hbar, TopicMessageSubmitTransaction } from "@hiero-ledger/sdk";
const OPERATOR = "0.0.10015230";
const TOPIC = "0.0.11345042";
const opHex = (process.env.HEDERA_OPERATOR_KEY ?? "").replace(/^0x/, "").trim();
const sha384Text = (v) => createHash("sha384").update(v, "utf8").digest("hex");
const { publicKey, secretKey } = ml_dsa65.keygen();
const payloadSha384 = sha384Text("lab-result-blob-demo");
const health = {
  v: "q-vitrn/health-audit@1", mode: "health-audit",
  subjectIdHash: sha384Text("q-vitrn/subject\npatient-demo-1"),
  encounterIdHash: sha384Text("enc-demo-1"),
  recordType: "lab", payloadSha384, jurisdiction: "US-demo", nonce: "ha" + Date.now().toString(36).slice(-5),
};
const canon = [health.v, health.subjectIdHash, health.encounterIdHash, health.recordType, health.payloadSha384, health.jurisdiction, health.nonce].join("\n");
const sig = ml_dsa65.sign(Buffer.from(canon, "utf8"), secretKey, { extraEntropy: false });
if (!ml_dsa65.verify(sig, Buffer.from(canon, "utf8"), publicKey)) throw new Error("verify fail");
const finance = {
  v: "q-vitrn/finance-audit@1", mode: "finance-audit",
  accountIdHash: sha384Text("q-vitrn/subject\nacct-demo-1"),
  instrument: "kyc-attestation", amountBucket: "1-10",
  payloadSha384: sha384Text("kyc-blob"), jurisdiction: "US-demo", nonce: "fa" + Date.now().toString(36).slice(-5),
};
const client = Client.forTestnet();
client.setOperator(AccountId.fromString(OPERATOR), PrivateKey.fromStringECDSA(opHex));
client.setMaxTransactionFee(new Hbar(10));
const out = { label: "tested (desk-held test key)", modes: [] };
for (const note of [health, { ...finance, honesty: "finance-audit-digest-only-no-pii" }]) {
  if (note.mode === "health-audit") note.honesty = "health-audit-digest-only-no-phi";
  const submit = await new TopicMessageSubmitTransaction().setTopicId(TOPIC).setMessage(JSON.stringify(note)).execute(client);
  const receipt = await submit.getReceipt(client);
  out.modes.push({ mode: note.mode, topicSequence: receipt.topicSequenceNumber?.toString() ?? null, topicTx: submit.transactionId.toString() });
}
client.close();
out.honesty = "Regulated audit schemas — digests only; additive stamp modes.";
console.log(JSON.stringify(out, null, 2));
