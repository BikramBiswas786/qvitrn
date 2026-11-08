import { createHash, createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import hqc from "hqc";
import { Client, AccountId, PrivateKey, Hbar, TopicMessageSubmitTransaction } from "@hiero-ledger/sdk";
const OPERATOR = "0.0.10015230";
const TOPIC = "0.0.11345042";
const opHex = (process.env.HEDERA_OPERATOR_KEY ?? "").replace(/^0x/, "").trim();
const sha384 = (b) => createHash("sha384").update(b).digest("hex");
const { publicKey, privateKey } = await hqc.keyPair();
const plaintext = Buffer.from(`hqc-job ${Date.now()}`, "utf8");
const { cyphertext, secret } = await hqc.encrypt(publicKey);
const key = Buffer.from(secret).subarray(0, 32);
const nonce = randomBytes(12);
const cipher = createCipheriv("aes-256-gcm", key, nonce);
const enc = Buffer.concat([cipher.update(plaintext), cipher.final()]);
const tag = cipher.getAuthTag();
const ciphertext = Buffer.concat([enc, tag]);
const ss2 = await hqc.decrypt(cyphertext, privateKey);
const decipher = createDecipheriv("aes-256-gcm", Buffer.from(ss2).subarray(0, 32), nonce);
decipher.setAuthTag(tag);
const round = Buffer.concat([decipher.update(enc), decipher.final()]);
if (!round.equals(plaintext)) throw new Error("unwrap fail");
const note = {
  v: "q-vitrn/hqc-payload@1", mode: "hqc-wrapped",
  plaintextSha384: sha384(plaintext), ciphertextSha384: sha384(ciphertext),
  recipientPkSha384: sha384(Buffer.from(publicKey)),
  hqcCiphertextSha384: sha384(Buffer.from(cyphertext)),
  honesty: "hqc-aesgcm-wrapped-payload-digest-only",
};
const client = Client.forTestnet();
client.setOperator(AccountId.fromString(OPERATOR), PrivateKey.fromStringECDSA(opHex));
client.setMaxTransactionFee(new Hbar(10));
const submit = await new TopicMessageSubmitTransaction().setTopicId(TOPIC).setMessage(JSON.stringify(note)).execute(client);
const receipt = await submit.getReceipt(client);
client.close();
console.log(JSON.stringify({
  label: "tested (desk-held test key)",
  mode: "hqc-wrapped",
  additiveTo: ["plaintext-hash", "mlkem768-wrapped"],
  topicSequence: receipt.topicSequenceNumber?.toString() ?? null,
  topicTx: submit.transactionId.toString(),
  unwrapOk: true,
  honesty: "HQC WASM KEM + AES-GCM; digests on HCS.",
}, null, 2));
