/**
 * Migration ceremony: ECDSA control proof + ML-DSA-65 bind → HCS dual-signed receipt.
 * Label: tested (desk-held test key).
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { secp256k1 } from "@noble/curves/secp256k1.js";
import { sha256 } from "@noble/hashes/sha2.js";
import {
  AccountId, Client, Hbar, PrivateKey, TopicMessageSubmitTransaction,
} from "@hiero-ledger/sdk";

const OPERATOR = "0.0.10015230";
const TOPIC = "0.0.11345042";
const opHex = (process.env.HEDERA_OPERATOR_KEY ?? "").replace(/^0x/, "").trim();
const keys = JSON.parse(readFileSync("/workspace/secrets/qvitrn-agent-keys.json", "utf8"));
const A = keys.agentUserA;
const ecdsaKey = PrivateKey.fromStringECDSA(A.privateKeyHex);
const operatorKey = PrivateKey.fromStringECDSA(opHex);

const sha384Text = (v) => createHash("sha384").update(v, "utf8").digest("hex");

const { publicKey, secretKey } = ml_dsa65.keygen();
const newPkHex = bytesToHex(publicKey);
const oldPkHex = bytesToHex(ecdsaKey.publicKey.toBytesRaw ? ecdsaKey.publicKey.toBytesRaw() : ecdsaKey.publicKey.toBytes());
// Hedera ECDSA public key bytes — use noble from private
const noblePriv = Uint8Array.from(Buffer.from(A.privateKeyHex.replace(/^0x/, ""), "hex"));
const noblePub = secp256k1.getPublicKey(noblePriv, true); // compressed 33
const oldEcdsaPkHex = bytesToHex(noblePub);

const boundAt = new Date().toISOString();
const nonce = "mig" + Date.now().toString(36).slice(-6);
const canonical = [
  "q-vitrn/migrate@1",
  A.accountId,
  oldEcdsaPkHex,
  newPkHex,
  nonce,
  boundAt,
].join("\n");
const message = new TextEncoder().encode(canonical);
const migrateHash = sha384Text(canonical);

const mlSig = ml_dsa65.sign(message, secretKey, { extraEntropy: false });
const digest = sha256(message);
const ecdsaSig = secp256k1.sign(digest, noblePriv); // Uint8Array(64) compact
const ecdsaSigHex = bytesToHex(ecdsaSig);

const mlOk = ml_dsa65.verify(mlSig, message, publicKey);
const ecdsaOk = secp256k1.verify(ecdsaSig, digest, noblePub);
if (!mlOk || !ecdsaOk) throw new Error("local dual verify failed");

const note = {
  v: "q-vitrn/migrate@1",
  oldAccountId: A.accountId,
  oldEcdsaPkPrefix: oldEcdsaPkHex.slice(0, 16),
  newMlDsa65PkPrefix: newPkHex.slice(0, 16),
  nonce,
  boundAt,
  migrateHash,
  dualSigned: true,
  label: "desk-held test key",
  honesty: "ecdsa-control-plus-mldsa65-bind",
};

const client = Client.forTestnet();
client.setOperator(AccountId.fromString(OPERATOR), operatorKey);
client.setMaxTransactionFee(new Hbar(10));
const out = { label: "tested (desk-held test key)", invention: "migration", migrateHash, steps: {} };
try {
  const submit = await new TopicMessageSubmitTransaction().setTopicId(TOPIC).setMessage(JSON.stringify(note)).execute(client);
  const receipt = await submit.getReceipt(client);
  out.steps.anchor = {
    topicSequence: receipt.topicSequenceNumber?.toString() ?? null,
    topicTx: submit.transactionId.toString(),
    mlOk,
    ecdsaOk,
  };
} finally {
  client.close();
}

mkdirSync("/tmp/qvitrn-demos", { recursive: true });
writeFileSync("/tmp/qvitrn-demos/migrate-demo.json", JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
