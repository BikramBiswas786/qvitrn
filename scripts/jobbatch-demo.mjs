/**
 * Job batch demo: 5 job intent hashes → Merkle root under q-vitrn/jobbatch@1 →
 * topic anchor + 90/10 royalty settle from a desk-held test account.
 * Label: tested (desk-held test key). Honesty: merkle-batch-not-stark.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createHash, randomBytes } from "node:crypto";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import {
  AccountId,
  Client,
  Hbar,
  PrivateKey,
  TokenId,
  TopicMessageSubmitTransaction,
  TransferTransaction,
} from "@hiero-ledger/sdk";

const TOKEN = "0.0.11345194";
const TOPIC = "0.0.11345042";
const SITE = process.env.QVITRN_SITE || "https://qvitrn.vercel.app";
const keys = JSON.parse(readFileSync("/workspace/secrets/qvitrn-agent-keys.json", "utf8"));
const A = keys.agentUserA; // payer / desk stand-in
const WORKER = keys.agentUserB;
const OWNER = keys.agentUserC;
const keyA = PrivateKey.fromStringECDSA(A.privateKeyHex);

function sha384Text(value) {
  return createHash("sha384").update(value, "utf8").digest("hex");
}
function utf8(s) {
  return new TextEncoder().encode(s);
}
function jobbatchPair(left, right) {
  const [a, b] = left < right ? [left, right] : [right, left];
  return sha384Text(`q-vitrn/jobbatch@1\n${a}\n${b}`);
}
function buildJobbatch(leaves) {
  const sorted = leaves.map((leaf, index) => ({ leaf, index })).sort((a, b) => (a.leaf < b.leaf ? -1 : 1));
  const proofs = leaves.map(() => []);
  let layer = sorted.map((item) => ({ hash: item.leaf, cover: [item.index] }));
  while (layer.length > 1) {
    const next = [];
    for (let i = 0; i < layer.length; i += 2) {
      const left = layer[i];
      const right = layer[i + 1];
      if (!right) {
        next.push(left);
        continue;
      }
      for (const index of left.cover) proofs[index].push(right.hash);
      for (const index of right.cover) proofs[index].push(left.hash);
      next.push({ hash: jobbatchPair(left.hash, right.hash), cover: [...left.cover, ...right.cover] });
    }
    layer = next;
  }
  return { root: layer[0].hash, proofs };
}
function verify(leaf, proof, root) {
  let acc = leaf;
  for (const s of proof) acc = jobbatchPair(acc, s);
  return acc === root;
}

const out = { label: "tested (desk-held test key)", honesty: "merkle-batch-not-stark", jobs: [], steps: {} };

// Create 5 ML-DSA-signed job intent hashes (local; mirrors q-vitrn/job@1 shape)
const { publicKey, secretKey } = ml_dsa65.keygen();
for (let i = 0; i < 5; i++) {
  const payloadSha384 = sha384Text(`ai-job-demo-${Date.now()}-${i}-${randomBytes(4).toString("hex")}`);
  const job = {
    schema: "q-vitrn/job@1",
    tool: "job_receipt",
    payeeAccountId: WORKER.accountId,
    computeUnits: 0,
    rateMicroUsd: 0,
    purpose: "Job receipt",
    nonce: randomBytes(8).toString("hex"),
    payloadSha384,
  };
  const canonical = JSON.stringify(job);
  const intent = sha384Text(canonical);
  const sig = ml_dsa65.sign(utf8(canonical), secretKey, { extraEntropy: false });
  const ok = ml_dsa65.verify(sig, utf8(canonical), publicKey);
  if (!ok) throw new Error("job sig failed");
  out.jobs.push({ intent, payloadSha384, nonce: job.nonce });
}

const leaves = out.jobs.map((j) => j.intent);
const { root, proofs } = buildJobbatch(leaves);
for (let i = 0; i < leaves.length; i++) {
  if (!verify(leaves[i], proofs[i], root)) throw new Error("proof fail " + i);
}
const gross = 5;
const workerAmt = Math.floor((gross * 9) / 10);
const ownerAmt = gross - workerAmt;
out.steps.tree = {
  root,
  n: 5,
  worker: workerAmt,
  dataOwner: ownerAmt,
  proofsOk: true,
  sampleProof0: proofs[0],
};
console.log(JSON.stringify({ tree: { root, n: 5, worker: workerAmt, dataOwner: ownerAmt } }));

const client = Client.forTestnet();
client.setOperator(AccountId.fromString(A.accountId), keyA);
client.setMaxTransactionFee(new Hbar(10));

const anchor = {
  v: "q-vitrn/jobbatch@1",
  root,
  n: 5,
  leaves,
  workerAccountId: WORKER.accountId,
  dataOwnerAccountId: OWNER.accountId,
  workerAmount: workerAmt,
  dataOwnerAmount: ownerAmt,
  tokenId: TOKEN,
  honesty: "merkle-batch-not-stark",
};
let message = JSON.stringify(anchor);
if (Buffer.byteLength(message) > 1024) {
  message = JSON.stringify({
    v: "q-vitrn/jobbatch@1",
    root,
    n: 5,
    leavesDigest: sha384Text(leaves.slice().sort().join("\n")),
    workerAccountId: WORKER.accountId,
    dataOwnerAccountId: OWNER.accountId,
    workerAmount: workerAmt,
    dataOwnerAmount: ownerAmt,
    tokenId: TOKEN,
    honesty: "merkle-batch-not-stark",
  });
}
const topicSubmit = await new TopicMessageSubmitTransaction().setTopicId(TOPIC).setMessage(message).execute(client);
const tr = await topicSubmit.getReceipt(client);
out.steps.anchor = {
  status: tr.status.toString(),
  topicSequence: tr.topicSequenceNumber?.toString() ?? null,
  topicTx: topicSubmit.transactionId.toString(),
  bytes: Buffer.byteLength(message),
};
console.log(JSON.stringify({ anchor: out.steps.anchor }));

const settle = await new TransferTransaction()
  .addTokenTransfer(TokenId.fromString(TOKEN), AccountId.fromString(A.accountId), -gross)
  .addTokenTransfer(TokenId.fromString(TOKEN), AccountId.fromString(WORKER.accountId), workerAmt)
  .addTokenTransfer(TokenId.fromString(TOKEN), AccountId.fromString(OWNER.accountId), ownerAmt)
  .setTransactionMemo(`jobbatch:${root.slice(0, 32)}`)
  .execute(client);
const sr = await settle.getReceipt(client);
out.steps.settle = {
  status: sr.status.toString(),
  settleTx: settle.transactionId.toString(),
  from: A.accountId,
  worker: WORKER.accountId,
  dataOwner: OWNER.accountId,
  workerAmount: workerAmt,
  dataOwnerAmount: ownerAmt,
};
console.log(JSON.stringify({ settle: out.steps.settle }));

// Live API preview (no execute required)
try {
  const res = await fetch(`${SITE}/api/jobbatch`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      op: "preview",
      leaves,
      workerAccountId: WORKER.accountId,
      dataOwnerAccountId: OWNER.accountId,
      gross,
    }),
  });
  const body = await res.json();
  out.steps.livePreview = {
    ok: !!body.ok,
    rootMatch: body.root === root,
    detail: body.detail || body.honesty || null,
    status: res.status,
  };
} catch (err) {
  out.steps.livePreview = { ok: false, detail: String(err?.message || err).slice(0, 120) };
}

out.ok = out.steps.anchor.topicSequence && out.steps.settle.status === "SUCCESS" && out.steps.tree.proofsOk;
writeFileSync("/workspace/qvitrn-docs/jobbatch-demo.json", JSON.stringify(out, null, 2));
client.close();
console.log(
  JSON.stringify(
    {
      DONE: true,
      ok: out.ok,
      topicSequence: out.steps.anchor.topicSequence,
      settleTx: out.steps.settle.settleTx,
      root,
      livePreview: out.steps.livePreview,
    },
    null,
    2,
  ),
);
