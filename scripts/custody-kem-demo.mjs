/** Additive custody pack mode: ML-KEM-768 sealed pack digests on custody topic. */
import { createHash, createCipheriv, randomBytes } from "node:crypto";
import { ml_kem768 } from "@noble/post-quantum/ml-kem.js";
import { Client, AccountId, PrivateKey, Hbar, TopicMessageSubmitTransaction } from "@hiero-ledger/sdk";

const OPERATOR = "0.0.10015230";
const CUSTODY = "0.0.11361992";
const TOPIC = "0.0.11345042";
const opHex = (process.env.HEDERA_OPERATOR_KEY ?? "").replace(/^0x/, "").trim();
if (!/^[0-9a-fA-F]{64}$/.test(opHex)) { console.error("HEDERA_OPERATOR_KEY required"); process.exit(1); }
const sha384 = (b) => createHash("sha384").update(b).digest("hex");

const pack = {
  v: "q-vitrn/custody-pack@1",
  label: "kem-sealed-demo",
  assetAccountId: "0.0.11360721",
  tokenId: "0.0.11345194",
  policy: { kind: "threshold-or-guarded", note: "desk pack" },
  sequences: [{ topicId: TOPIC, sequence: 98, v: "q-vitrn/jobbatch-mldsa@1" }],
  schedules: [],
  primaryTopicId: TOPIC,
  custodyTopicId: CUSTODY,
  createdAt: new Date().toISOString(),
};
const packJson = Buffer.from(JSON.stringify(pack), "utf8");
const packRoot = sha384(packJson);
const recipient = ml_kem768.keygen();
const { cipherText, sharedSecret } = ml_kem768.encapsulate(recipient.publicKey);
const nonce = randomBytes(12);
const cipher = createCipheriv("aes-256-gcm", Buffer.from(sharedSecret), nonce);
const enc = Buffer.concat([cipher.update(packJson), cipher.final()]);
const tag = cipher.getAuthTag();
const ciphertext = Buffer.concat([enc, tag]);

const note = {
  v: "q-vitrn/custody-root@1",
  mode: "mlkem768-sealed",
  packRoot,
  ciphertextSha384: sha384(ciphertext),
  recipientPkSha384: sha384(Buffer.from(recipient.publicKey)),
  kemCiphertextSha384: sha384(Buffer.from(cipherText)),
  honesty: "custody-mlkem768-sealed-digests-only",
};
const client = Client.forTestnet();
client.setOperator(AccountId.fromString(OPERATOR), PrivateKey.fromStringECDSA(opHex));
client.setMaxTransactionFee(new Hbar(10));
const submit = await new TopicMessageSubmitTransaction().setTopicId(CUSTODY).setMessage(JSON.stringify(note)).execute(client);
const receipt = await submit.getReceipt(client);
client.close();
console.log(JSON.stringify({
  label: "tested (desk-held test key)",
  mode: "mlkem768-sealed",
  additiveTo: ["plain-root"],
  packRoot,
  custodyTopic: CUSTODY,
  topicSequence: receipt.topicSequenceNumber?.toString() ?? null,
  topicTx: submit.transactionId.toString(),
  honesty: "Custody pack sealed with ML-KEM-768; root+digests on custody topic.",
}, null, 2));
