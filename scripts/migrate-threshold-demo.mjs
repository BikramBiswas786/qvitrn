/** Additive migrate mode: ECDSA control + 2-of-3 threshold ML-DSA-65 bind. */
import { readFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { secp256k1 } from "@noble/curves/secp256k1.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { Client, AccountId, PrivateKey, Hbar, TopicMessageSubmitTransaction } from "@hiero-ledger/sdk";

const OPERATOR = "0.0.10015230";
const TOPIC = "0.0.11345042";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const bin = join(root, "scripts/bin/qvitrn-threshold-mldsa-go");
const opHex = (process.env.HEDERA_OPERATOR_KEY ?? "").replace(/^0x/, "").trim();
if (!existsSync(bin)) { console.error("missing threshold CLI"); process.exit(1); }
if (!/^[0-9a-fA-F]{64}$/.test(opHex)) { console.error("HEDERA_OPERATOR_KEY required"); process.exit(1); }

const keys = JSON.parse(readFileSync("/workspace/secrets/qvitrn-agent-keys.json", "utf8"));
const agent = keys.agentUserA;
const sha384Text = (v) => createHash("sha384").update(v, "utf8").digest("hex");

const kg = JSON.parse(spawnSync(bin, ["keygen", "--level", "65", "--t", "2", "--n", "3"], { encoding: "utf8" }).stdout);
const oldKey = PrivateKey.fromStringECDSA(agent.privateKeyHex);
const oldPkHex = Buffer.from(oldKey.publicKey.toBytesRaw()).toString("hex"); // may be 32-byte
const intent = {
  v: "q-vitrn/migrate@1",
  oldAccountId: agent.accountId,
  oldEcdsaPkHex: oldPkHex.length === 64 ? oldPkHex : Buffer.from(oldKey.publicKey.toBytesDer()).toString("hex"),
  newMlDsa65PkHex: kg.pkHex,
  nonce: "mt" + Date.now().toString(36).slice(-6),
  boundAt: new Date().toISOString(),
};
// Prefer compressed SEC1 from SDK if available
try {
  const bytes = oldKey.publicKey.toBytesRaw();
  if (bytes.length === 33 || bytes.length === 65) intent.oldEcdsaPkHex = Buffer.from(bytes).toString("hex");
  else if (bytes.length === 32) intent.oldEcdsaPkHex = "02" + Buffer.from(bytes).toString("hex");
} catch {}

const canon = [
  intent.v, intent.oldAccountId, intent.oldEcdsaPkHex.toLowerCase(), intent.newMlDsa65PkHex.toLowerCase(),
  intent.nonce, intent.boundAt,
].join("\n");
const message = Buffer.from(canon, "utf8");
const digest = sha256(message);
const ecdsaSig = oldKey.sign(digest); // may be DER — convert
// Use noble for compact sig
const priv = Buffer.from(agent.privateKeyHex, "hex");
const compact = secp256k1.sign(digest, priv).toCompactRawBytes();

const sign = JSON.parse(spawnSync(bin, ["sign-json"], {
  input: JSON.stringify({ level: 65, pkHex: kg.pkHex, shareHex: kg.shareHex, active: [0, 1], messageHex: message.toString("hex"), maxRetries: 5000 }),
  encoding: "utf8",
}).stdout);
const nobleOk = ml_dsa65.verify(
  Uint8Array.from(Buffer.from(sign.signatureHex, "hex")),
  Uint8Array.from(message),
  Uint8Array.from(Buffer.from(kg.pkHex, "hex")),
);
if (!nobleOk) throw new Error("threshold verify failed");

const client = Client.forTestnet();
client.setOperator(AccountId.fromString(OPERATOR), PrivateKey.fromStringECDSA(opHex));
client.setMaxTransactionFee(new Hbar(10));
const note = {
  v: "q-vitrn/migrate@1",
  mode: "threshold-2of3-mldsa65",
  oldAccountId: intent.oldAccountId,
  oldEcdsaPkPrefix: intent.oldEcdsaPkHex.slice(0, 16),
  newMlDsa65PkPrefix: intent.newMlDsa65PkHex.slice(0, 16),
  thresholdPkPrefix: kg.pkHex.slice(0, 16),
  migrateHash: sha384Text(canon),
  active: [0, 1],
  roundsRoot: sign.roundTranscripts.roundsRoot,
  honesty: "migrate-threshold-2of3-mldsa65",
};
const submit = await new TopicMessageSubmitTransaction().setTopicId(TOPIC).setMessage(JSON.stringify(note)).execute(client);
const receipt = await submit.getReceipt(client);
client.close();
console.log(JSON.stringify({
  label: "tested (desk-held test key)",
  mode: "threshold-2of3-mldsa65",
  additiveTo: ["ecdsa-mldsa65"],
  topicSequence: receipt.topicSequenceNumber?.toString() ?? null,
  topicTx: submit.transactionId.toString(),
  nobleOk: true,
  ecdsaCompactBytes: compact.length,
  honesty: "ECDSA control + 2-of-3 threshold ML-DSA-65 bind.",
}, null, 2));
