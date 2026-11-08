/** Additive ML-KEM-768 wrapped job payload. Desk keys. Digests only on HCS. */
import { createHash, createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { ml_kem768 } from "@noble/post-quantum/ml-kem.js";
import { Client, AccountId, PrivateKey, Hbar, TopicMessageSubmitTransaction } from "@hiero-ledger/sdk";

const OPERATOR = "0.0.10015230";
const TOPIC = "0.0.11345042";
const opHex = (process.env.HEDERA_OPERATOR_KEY ?? "").replace(/^0x/, "").trim();
if (!/^[0-9a-fA-F]{64}$/.test(opHex)) { console.error("HEDERA_OPERATOR_KEY required"); process.exit(1); }

const sha384 = (buf) => createHash("sha384").update(buf).digest("hex");
const plaintext = Buffer.from(`kem-job-payload ${Date.now()} desk demo — stays off-chain except digests`, "utf8");
const recipient = ml_kem768.keygen();
const { cipherText, sharedSecret } = ml_kem768.encapsulate(recipient.publicKey);
const nonce = randomBytes(12);
const cipher = createCipheriv("aes-256-gcm", Buffer.from(sharedSecret), nonce);
const enc = Buffer.concat([cipher.update(plaintext), cipher.final()]);
const tag = cipher.getAuthTag();
const ciphertext = Buffer.concat([enc, tag]);

// Round-trip check
const ss2 = ml_kem768.decapsulate(cipherText, recipient.secretKey);
const decipher = createDecipheriv("aes-256-gcm", Buffer.from(ss2), nonce);
decipher.setAuthTag(tag);
const round = Buffer.concat([decipher.update(enc), decipher.final()]);
if (!round.equals(plaintext)) throw new Error("unwrap mismatch");

const note = {
  v: "q-vitrn/kem-payload@1",
  mode: "mlkem768-wrapped",
  plaintextSha384: sha384(plaintext),
  ciphertextSha384: sha384(ciphertext),
  recipientPkSha384: sha384(Buffer.from(recipient.publicKey)),
  kemCiphertextSha384: sha384(Buffer.from(cipherText)),
  honesty: "mlkem768-aesgcm-wrapped-payload-digest-only-on-hcs",
};

const client = Client.forTestnet();
client.setOperator(AccountId.fromString(OPERATOR), PrivateKey.fromStringECDSA(opHex));
client.setMaxTransactionFee(new Hbar(10));
const submit = await new TopicMessageSubmitTransaction().setTopicId(TOPIC).setMessage(JSON.stringify(note)).execute(client);
const receipt = await submit.getReceipt(client);
client.close();
console.log(JSON.stringify({
  label: "tested (desk-held test key)",
  mode: "mlkem768-wrapped",
  additiveTo: ["plaintext-hash"],
  plaintextSha384: note.plaintextSha384,
  ciphertextSha384: note.ciphertextSha384,
  topicSequence: receipt.topicSequenceNumber?.toString() ?? null,
  topicTx: submit.transactionId.toString(),
  unwrapOk: true,
  honesty: "ML-KEM-768 + AES-256-GCM; HCS digests only. Additive to plaintext-hash jobs.",
}, null, 2));
