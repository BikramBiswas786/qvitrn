/** Additive hybrid stamp: ML-DSA-65 + SLH-DSA-SHA2-128f. Desk keys. */
import { createHash } from "node:crypto";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { slh_dsa_sha2_128f } from "@noble/post-quantum/slh-dsa.js";
import { Client, AccountId, PrivateKey, Hbar, TopicMessageSubmitTransaction } from "@hiero-ledger/sdk";

const OPERATOR = "0.0.10015230";
const TOPIC = "0.0.11345042";
const opHex = (process.env.HEDERA_OPERATOR_KEY ?? "").replace(/^0x/, "").trim();
if (!/^[0-9a-fA-F]{64}$/.test(opHex)) { console.error("HEDERA_OPERATOR_KEY required"); process.exit(1); }

const sha384 = (buf) => createHash("sha384").update(buf).digest("hex");
const msg = Buffer.from("q-vitrn/hybrid-stamp-demo\n" + Date.now(), "utf8");
const mldsa = ml_dsa65.keygen();
const slh = slh_dsa_sha2_128f.keygen();
const mldsaSig = ml_dsa65.sign(msg, mldsa.secretKey, { extraEntropy: false });
const slhSig = slh_dsa_sha2_128f.sign(msg, slh.secretKey);
const ok =
  ml_dsa65.verify(mldsaSig, msg, mldsa.publicKey) &&
  slh_dsa_sha2_128f.verify(slhSig, msg, slh.publicKey);
if (!ok) throw new Error("hybrid verify failed");
const hybridRoot = sha384(Buffer.concat([mldsa.publicKey, slh.publicKey, mldsaSig, slhSig]));

const client = Client.forTestnet();
client.setOperator(AccountId.fromString(OPERATOR), PrivateKey.fromStringECDSA(opHex));
client.setMaxTransactionFee(new Hbar(10));
const note = {
  v: "q-vitrn/hybrid-stamp@1",
  mode: "hybrid-mldsa65-slh128f",
  purpose: "hybrid-stamp-demo",
  messageSha384: sha384(msg),
  hybridRoot,
  mldsaPkSha384: sha384(mldsa.publicKey),
  slhPkSha384: sha384(slh.publicKey),
  honesty: "hybrid-mldsa65-and-slh128f-both-verified",
};
const submit = await new TopicMessageSubmitTransaction().setTopicId(TOPIC).setMessage(JSON.stringify(note)).execute(client);
const receipt = await submit.getReceipt(client);
client.close();
console.log(JSON.stringify({
  label: "tested (desk-held test key)",
  mode: "hybrid-mldsa65-slh128f",
  additiveTo: ["mldsa65"],
  hybridRoot,
  topicSequence: receipt.topicSequenceNumber?.toString() ?? null,
  topicTx: submit.transactionId.toString(),
  nobleOk: true,
  honesty: "Both ML-DSA-65 and SLH-DSA-SHA2-128f verified over the same message.",
}, null, 2));
