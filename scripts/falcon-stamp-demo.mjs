/** Additive Falcon-padded stamp demo (desk-held ephemeral keys). Round-3 Falcon — NOT FIPS 206. */
import { createHash } from "node:crypto";
import { Client, AccountId, PrivateKey, Hbar, TopicMessageSubmitTransaction } from "@hiero-ledger/sdk";
import { loadFalcon, FALCON_512, FALCON_1024, FALCON_HONESTY } from "@qvitrn/falcon-wasm";

const OPERATOR = process.env.HEDERA_OPERATOR_ID || "0.0.10015230";
const TOPIC = "0.0.11345042";
const opHex = (process.env.HEDERA_OPERATOR_KEY ?? "").replace(/^0x/, "").trim();
if (!/^[0-9a-fA-F]{64}$/.test(opHex)) {
  console.error("HEDERA_OPERATOR_KEY required");
  process.exit(1);
}

const sha384 = (buf) => createHash("sha384").update(buf).digest("hex");
const falcon = await loadFalcon();
falcon.useSystemRng();

async function demo(level) {
  const sizes = level === 1024 ? FALCON_1024 : FALCON_512;
  const mode = level === 1024 ? "falcon-1024" : "falcon-512";
  const msg = Buffer.from(`q-vitrn/falcon-stamp-demo/${mode}\n${Date.now()}`, "utf8");
  const keys = falcon.keygen(level);
  const sig = falcon.sign(keys.secretKey, msg, level);
  const ok = falcon.verify(keys.publicKey, msg, sig, level);
  if (!ok) throw new Error(`${mode} verify failed`);
  if (keys.publicKey.length !== sizes.publicKeyBytes || sig.length !== sizes.signatureBytes) {
    throw new Error(`${mode} size mismatch`);
  }
  // tamper checks
  const badMsg = Buffer.from(msg);
  badMsg[0] ^= 1;
  if (falcon.verify(keys.publicKey, badMsg, sig, level)) throw new Error("tampered msg accepted");
  const badSig = Buffer.from(sig);
  badSig[40] ^= 1;
  if (falcon.verify(keys.publicKey, msg, badSig, level)) throw new Error("tampered sig accepted");

  const falconRoot = sha384(Buffer.concat([keys.publicKey, sig]));
  const client = Client.forTestnet();
  client.setOperator(AccountId.fromString(OPERATOR), PrivateKey.fromStringECDSA(opHex));
  client.setMaxTransactionFee(new Hbar(10));
  const note = {
    v: "q-vitrn/falcon-stamp@1",
    mode,
    level,
    purpose: "falcon-stamp-demo",
    messageSha384: sha384(msg),
    falconRoot,
    pkSha384: sha384(keys.publicKey),
    sigSha384: sha384(sig),
    pkBytes: sizes.publicKeyBytes,
    sigBytes: sizes.signatureBytes,
    honesty: "round3-falcon-padded-not-fips206-fn-dsa",
    label: "tested (desk-held ephemeral key)",
  };
  const submit = await new TopicMessageSubmitTransaction()
    .setTopicId(TOPIC)
    .setMessage(JSON.stringify(note))
    .execute(client);
  const receipt = await submit.getReceipt(client);
  client.close();
  return {
    label: "tested (desk-held ephemeral key)",
    mode,
    level,
    additiveTo: ["mldsa65", "hybrid-mldsa65-slh128f"],
    falconRoot,
    pkBytes: sizes.publicKeyBytes,
    sigBytes: sizes.signatureBytes,
    topicSequence: receipt.topicSequenceNumber?.toString() ?? null,
    topicTx: submit.transactionId.toString(),
    verifyOk: true,
    honesty: FALCON_HONESTY,
  };
}

const out512 = await demo(512);
const out1024 = await demo(1024);
console.log(JSON.stringify({ falcon512: out512, falcon1024: out1024 }, null, 2));
