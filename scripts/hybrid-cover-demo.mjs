/** Hybrid SLH cover note for threshold / ladder value paths (additive authMode). */
import { createHash } from "node:crypto";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { slh_dsa_sha2_128f } from "@noble/post-quantum/slh-dsa.js";
import { Client, AccountId, PrivateKey, Hbar, TopicMessageSubmitTransaction } from "@hiero-ledger/sdk";
const OPERATOR = "0.0.10015230";
const TOPIC = "0.0.11345042";
const opHex = (process.env.HEDERA_OPERATOR_KEY ?? "").replace(/^0x/, "").trim();
const sha384 = (b) => createHash("sha384").update(b).digest("hex");
const msg = Buffer.from("q-vitrn/ladder-or-tthreshold-cover\n" + Date.now(), "utf8");
const mldsa = ml_dsa65.keygen();
const slh = slh_dsa_sha2_128f.keygen();
const ms = ml_dsa65.sign(msg, mldsa.secretKey, { extraEntropy: false });
const ss = slh_dsa_sha2_128f.sign(msg, slh.secretKey);
const ok = ml_dsa65.verify(ms, msg, mldsa.publicKey) && slh_dsa_sha2_128f.verify(ss, msg, slh.publicKey);
if (!ok) throw new Error("hybrid fail");
const hybridRoot = sha384(Buffer.concat([mldsa.publicKey, slh.publicKey, ms, ss]));
const client = Client.forTestnet();
client.setOperator(AccountId.fromString(OPERATOR), PrivateKey.fromStringECDSA(opHex));
client.setMaxTransactionFee(new Hbar(10));
const notes = [
  { v: "q-vitrn/tthreshold-hybrid-cover@1", page: "tthreshold", authMode: "hybrid-mldsa65-slh128f", hybridRoot, honesty: "additive-hybrid-cover" },
  { v: "q-vitrn/ladder-hybrid-cover@1", page: "ladder", authMode: "hybrid-mldsa65-slh128f", hybridRoot, honesty: "additive-hybrid-cover" },
];
const out = { label: "tested (desk-held test key)", covers: [] };
for (const note of notes) {
  const submit = await new TopicMessageSubmitTransaction().setTopicId(TOPIC).setMessage(JSON.stringify(note)).execute(client);
  const receipt = await submit.getReceipt(client);
  out.covers.push({ page: note.page, topicSequence: receipt.topicSequenceNumber?.toString() ?? null, topicTx: submit.transactionId.toString() });
}
client.close();
out.hybridRoot = hybridRoot;
out.honesty = "Hybrid ML-DSA-65+SLH cover notes for /tthreshold and /ladder authMode.";
console.log(JSON.stringify(out, null, 2));
