/** Additive Falcon hybrid demos (Falcon-512 ∧ SLH|ML-DSA). Round-3 Falcon — NOT FIPS 206. */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { Client, AccountId, PrivateKey, Hbar, TopicMessageSubmitTransaction } from "@hiero-ledger/sdk";
import { loadFalcon, FALCON_512 } from "@qvitrn/falcon-wasm";
import { slh_dsa_sha2_128f } from "@noble/post-quantum/slh-dsa.js";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";

const TOPIC = "0.0.11345042";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const keysFile = JSON.parse(readFileSync("/workspace/secrets/qvitrn-agent-keys.json", "utf8"));
const agent = keysFile.agentUserA;
const sha384 = (b) => createHash("sha384").update(b).digest("hex");
const falcon = await loadFalcon();
falcon.useSystemRng();

async function cover(mode) {
  const msg = Buffer.from(`q-vitrn/falcon-hybrid\n${mode}\n${Date.now()}`, "utf8");
  const fk = falcon.keygen(512);
  const fs = falcon.sign(fk.secretKey, msg, 512);
  if (!falcon.verify(fk.publicKey, msg, fs, 512)) throw new Error("falcon fail");
  let secondKind, secondPk, secondSig;
  if (mode === "hybrid-falcon512-slh128f") {
    const slh = slh_dsa_sha2_128f.keygen();
    const ss = slh_dsa_sha2_128f.sign(msg, slh.secretKey);
    if (!slh_dsa_sha2_128f.verify(ss, msg, slh.publicKey)) throw new Error("slh fail");
    secondKind = "slh128f"; secondPk = slh.publicKey; secondSig = ss;
  } else {
    const mldsa = ml_dsa65.keygen();
    const ms = ml_dsa65.sign(msg, mldsa.secretKey, { extraEntropy: false });
    if (!ml_dsa65.verify(ms, msg, mldsa.publicKey)) throw new Error("mldsa fail");
    secondKind = "mldsa65"; secondPk = mldsa.publicKey; secondSig = ms;
  }
  const falconRoot = sha384(Buffer.concat([fk.publicKey, fs]));
  const hybridRoot = sha384(Buffer.concat([fk.publicKey, secondPk, fs, secondSig]));
  return {
    mode, falconRoot, hybridRoot, secondKind,
    messageSha384: sha384(msg),
    pkBytes: FALCON_512.publicKeyBytes,
    sigBytes: FALCON_512.signatureBytes,
  };
}

async function anchor(coverObj, page) {
  const note = {
    v: page === "ladder" ? "q-vitrn/ladder-falcon-hybrid-cover@1" : "q-vitrn/falcon-hybrid-stamp@1",
    page,
    mode: coverObj.mode,
    authMode: coverObj.mode,
    purpose: `${page}-falcon-hybrid-demo`,
    falconRoot: coverObj.falconRoot,
    hybridRoot: coverObj.hybridRoot,
    secondKind: coverObj.secondKind,
    messageSha384: coverObj.messageSha384,
    honesty: "round3-falcon512-and-second-pq-both-verified-not-fips206",
    signerType: "desk-held-agentUserA",
    signerAccount: agent.accountId,
    label: "tested (desk-held ephemeral falcon hybrid + agent submit)",
  };
  const client = Client.forTestnet();
  client.setOperator(AccountId.fromString(agent.accountId), PrivateKey.fromStringECDSA(agent.privateKeyHex.replace(/^0x/, "")));
  client.setMaxTransactionFee(new Hbar(10));
  const submit = await new TopicMessageSubmitTransaction().setTopicId(TOPIC).setMessage(JSON.stringify(note)).execute(client);
  const receipt = await submit.getReceipt(client);
  client.close();
  return {
    mode: coverObj.mode, page,
    topicSequence: receipt.topicSequenceNumber?.toString() ?? null,
    topicTx: submit.transactionId.toString(),
    hybridRoot: coverObj.hybridRoot, secondKind: coverObj.secondKind,
  };
}

const out = { label: "tested (desk-held agentUserA)", covers: [] };
for (const mode of ["hybrid-falcon512-slh128f", "hybrid-falcon512-mldsa65"]) {
  const c = await cover(mode);
  out.covers.push(await anchor(c, "stamp"));
  out.covers.push(await anchor(c, "ladder"));
}
mkdirSync(join(root, "native/jobbatch-stark/fixtures/demo-wave-2026-11-08"), { recursive: true });
writeFileSync(join(root, "native/jobbatch-stark/fixtures/demo-wave-2026-11-08/falcon-hybrid-demo.json"), JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
