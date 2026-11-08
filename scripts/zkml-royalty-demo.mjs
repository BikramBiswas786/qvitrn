/**
 * Threshold-gated zkML royalty: RISC Zero STARK (linear classifier in guest)
 * AND 2-of-3 threshold ML-DSA-65 must both verify before HCS royalty release note.
 * Label: tested (desk-held test key). pqSound true only for STARK-only receipt.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import {
  AccountId, Client, Hbar, PrivateKey, TopicMessageSubmitTransaction, TransferTransaction, TokenId,
} from "@hiero-ledger/sdk";

const OPERATOR = "0.0.10015230";
const TOKEN = "0.0.11345194";
const TOPIC = "0.0.11345042";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const starkBin = join(root, "scripts/bin/qvitrn-zkml-linear");
const thBin = join(root, "scripts/bin/qvitrn-threshold-mldsa-go");
const opHex = (process.env.HEDERA_OPERATOR_KEY ?? "").replace(/^0x/, "").trim();
if (!existsSync(starkBin) || !existsSync(thBin)) { console.error("missing CLIs"); process.exit(1); }

const keys = JSON.parse(readFileSync("/workspace/secrets/qvitrn-agent-keys.json", "utf8"));
const worker = keys.agentUserA.accountId;
const dataOwner = keys.agentUserB.accountId;
const sha384Text = (v) => createHash("sha384").update(v, "utf8").digest("hex");

const prove = JSON.parse(spawnSync(starkBin, ["prove", "2", "4", "3", "-1", "1"], { encoding: "utf8", maxBuffer: 8<<20 }).stdout);
const verified = JSON.parse(spawnSync(starkBin, ["verify", prove.receiptPath], { encoding: "utf8" }).stdout);
if (!verified.ok || verified.pqSound !== true || prove.label !== 1) throw new Error("stark gate failed");

const kg = JSON.parse(spawnSync(thBin, ["keygen", "--level", "65", "--t", "2", "--n", "3"], { encoding: "utf8" }).stdout);
const releaseLines = [
  "q-vitrn/zkml-royalty@1",
  prove.inputDigestHex,
  String(prove.label),
  prove.imageIdHex.slice(0, 32),
  worker,
  dataOwner,
  "2", // gross
  TOKEN,
  "zk" + Date.now().toString(36).slice(-6),
];
const message = Buffer.from(releaseLines.join("\n"), "utf8");
const sign = JSON.parse(spawnSync(thBin, ["sign-json"], {
  input: JSON.stringify({
    level: 65, pkHex: kg.pkHex, shareHex: kg.shareHex, active: [0, 1],
    messageHex: message.toString("hex"), maxRetries: 5000,
  }),
  encoding: "utf8",
}).stdout);
const nobleOk = ml_dsa65.verify(
  Uint8Array.from(Buffer.from(sign.signatureHex, "hex")),
  Uint8Array.from(message),
  Uint8Array.from(Buffer.from(kg.pkHex, "hex")),
);
if (!nobleOk) throw new Error("threshold 65 verify failed");

const out = {
  label: "tested (desk-held test key)",
  invention: "zkml-royalty",
  pqSound: true,
  stark: { label: prove.label, inputDigestHex: prove.inputDigestHex, scheme: prove.scheme },
  threshold: { nobleMlDsa65Verify: true, roundsRoot: sign.roundTranscripts.roundsRoot },
  steps: {},
};

const client = Client.forTestnet();
client.setOperator(AccountId.fromString(OPERATOR), PrivateKey.fromStringECDSA(opHex));
client.setMaxTransactionFee(new Hbar(10));
try {
  const note = {
    v: "q-vitrn/zkml-royalty@1",
    inputDigestHex: prove.inputDigestHex,
    label: prove.label,
    imageIdPrefix: prove.imageIdHex.slice(0, 32),
    journalHex: prove.journalHex.slice(0, 80),
    workerAccountId: worker,
    dataOwnerAccountId: dataOwner,
    workerAmount: 1,
    dataOwnerAmount: 1,
    tokenId: TOKEN,
    roundsRoot: sign.roundTranscripts.roundsRoot,
    pqSound: true,
    scheme: "risc0-stark-linear+threshold-mldsa-65",
    honesty: "stark-and-threshold-both-required",
  };
  const submit = await new TopicMessageSubmitTransaction().setTopicId(TOPIC).setMessage(JSON.stringify(note)).execute(client);
  const receipt = await submit.getReceipt(client);
  out.steps.anchor = {
    topicSequence: receipt.topicSequenceNumber?.toString() ?? null,
    topicTx: submit.transactionId.toString(),
  };

  // Settle 1+1 only after both gates
  const transfer = await new TransferTransaction()
    .addTokenTransfer(TokenId.fromString(TOKEN), AccountId.fromString(OPERATOR), -2)
    .addTokenTransfer(TokenId.fromString(TOKEN), AccountId.fromString(worker), 1)
    .addTokenTransfer(TokenId.fromString(TOKEN), AccountId.fromString(dataOwner), 1)
    .setTransactionMemo(`zkml:${prove.inputDigestHex.slice(0, 20)}`)
    .execute(client);
  const settleReceipt = await transfer.getReceipt(client);
  out.steps.settle = {
    status: settleReceipt.status.toString(),
    settleTx: transfer.transactionId.toString(),
  };
} finally {
  client.close();
}

mkdirSync("/tmp/qvitrn-demos", { recursive: true });
writeFileSync("/tmp/qvitrn-demos/zkml-royalty-demo.json", JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
