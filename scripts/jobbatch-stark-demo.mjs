/**
 * Live PQ-sound STARK job-batch: prove on box → verify CLI → HCS → settle iff verify.
 * Label: tested (desk-held test accounts). Does not touch protected schedule/cage/vault ids.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  AccountId, Client, Hbar, PrivateKey, TokenId, TransferTransaction, TopicMessageSubmitTransaction,
} from "@hiero-ledger/sdk";

const OPERATOR = "0.0.10015230";
const TOKEN = "0.0.11345194";
const TOPIC = "0.0.11345042";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const bin = join(root, "scripts/bin/qvitrn-jobbatch-stark");
const opHex = (process.env.HEDERA_OPERATOR_KEY ?? "").replace(/^0x/, "").trim();
if (!existsSync(bin)) { console.error("missing stark CLI"); process.exit(1); }
if (!/^[0-9a-fA-F]{64}$/.test(opHex)) { console.error("HEDERA_OPERATOR_KEY required"); process.exit(1); }

const keys = JSON.parse(readFileSync("/workspace/secrets/qvitrn-agent-keys.json", "utf8"));
const worker = keys.agentUserA.accountId;
const dataOwner = keys.agentUserB.accountId;

const materials = [
  `job-receipt-1:${Date.now()}`,
  `job-receipt-2:${Date.now()}`,
  `job-receipt-3:${Date.now()}`,
  `job-receipt-4:${Date.now()}`,
];
const leaves = materials.map((m) => createHash("sha256").update(m, "utf8").digest("hex"));

const prove = spawnSync(bin, ["prove", ...leaves], { encoding: "utf8", maxBuffer: 8 * 1024 * 1024 });
if (prove.status !== 0) {
  console.error(prove.stderr || prove.stdout);
  process.exit(1);
}
const proved = JSON.parse(prove.stdout);
if (proved.pqSound !== true) throw new Error("pqSound not true");
const verify = spawnSync(bin, ["verify", proved.receiptPath], { encoding: "utf8" });
const verified = JSON.parse(verify.stdout);
if (!verified.ok || verified.pqSound !== true) throw new Error("verify failed");
if (verified.rootHex !== proved.rootHex) throw new Error("root mismatch");

const out = {
  label: "tested (desk-held test accounts)",
  pqSound: true,
  scheme: proved.scheme,
  n: proved.n,
  rootHex: proved.rootHex,
  imageIdHex: proved.imageIdHex,
  receiptPath: proved.receiptPath,
  steps: { prove: true, verify: true },
};

const client = Client.forTestnet();
client.setOperator(AccountId.fromString(OPERATOR), PrivateKey.fromStringECDSA(opHex));
client.setMaxTransactionFee(new Hbar(10));

try {
  const anchor = {
    v: "q-vitrn/jobbatch-stark@1",
    rootHex: proved.rootHex,
    journalHex: proved.journalHex.slice(0, 128),
    imageIdHex: proved.imageIdHex.slice(0, 64),
    n: proved.n,
    workerAccountId: worker,
    dataOwnerAccountId: dataOwner,
    workerAmount: 3,
    dataOwnerAmount: 1,
    tokenId: TOKEN,
    pqSound: true,
    scheme: "risc0-stark-merkle-batch",
    honesty: "risc0-stark-no-groth16",
  };
  let msg = JSON.stringify(anchor);
  if (Buffer.byteLength(msg) > 1024) {
    delete anchor.journalHex;
    msg = JSON.stringify(anchor);
  }
  const submit = await new TopicMessageSubmitTransaction().setTopicId(TOPIC).setMessage(msg).execute(client);
  const receipt = await submit.getReceipt(client);
  out.steps.anchor = {
    topicSequence: receipt.topicSequenceNumber?.toString() ?? null,
    topicTx: submit.transactionId.toString(),
  };

  // Settle only after verify (already gated above).
  const gross = 4;
  const workerAmt = Math.floor((gross * 9) / 10);
  const ownerAmt = gross - workerAmt;
  const transfer = await new TransferTransaction()
    .addTokenTransfer(TokenId.fromString(TOKEN), AccountId.fromString(OPERATOR), -gross)
    .addTokenTransfer(TokenId.fromString(TOKEN), AccountId.fromString(worker), workerAmt)
    .addTokenTransfer(TokenId.fromString(TOKEN), AccountId.fromString(dataOwner), ownerAmt)
    .setTransactionMemo(`jbstark:${proved.rootHex.slice(0, 24)}`)
    .execute(client);
  const settleReceipt = await transfer.getReceipt(client);
  out.steps.settle = {
    status: settleReceipt.status.toString(),
    settleTx: transfer.transactionId.toString(),
    worker: workerAmt,
    dataOwner: ownerAmt,
    gross,
  };
} finally {
  client.close();
}

mkdirSync("/tmp/qvitrn-demos", { recursive: true });
writeFileSync("/tmp/qvitrn-demos/jobbatch-stark-demo.json", JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
