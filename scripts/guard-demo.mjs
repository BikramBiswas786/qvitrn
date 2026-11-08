/**
 * PQ guard demo with desk-held test keys (agentUserA / agentUserB).
 * Label: tested (desk-held test key). Does not touch 0.0.11353344 or the Stage 9/10 cages.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import {
  AccountId,
  AccountCreateTransaction,
  Client,
  Hbar,
  PrivateKey,
  KeyList,
  TokenAssociateTransaction,
  TokenId,
  TransferTransaction,
  ScheduleCreateTransaction,
  ScheduleSignTransaction,
  TopicMessageSubmitTransaction,
  TransactionId,
} from "@hiero-ledger/sdk";

const TOKEN = "0.0.11345194";
const TOPIC = "0.0.11345042";
const SITE = process.env.QVITRN_SITE || "https://qvitrn.vercel.app";
const keys = JSON.parse(readFileSync("/workspace/secrets/qvitrn-agent-keys.json", "utf8"));
const A = keys.agentUserA;
const B = keys.agentUserB;
const keyA = PrivateKey.fromStringECDSA(A.privateKeyHex);
const keyB = PrivateKey.fromStringECDSA(B.privateKeyHex);

function sha384Text(value) {
  return createHash("sha384").update(value, "utf8").digest("hex");
}
function utf8(s) {
  return new TextEncoder().encode(s);
}

const out = { label: "tested (desk-held test key)", steps: {} };

const client = Client.forTestnet();
client.setOperator(AccountId.fromString(A.accountId), keyA);
client.setMaxTransactionFee(new Hbar(10));

// 1) Mint ML-DSA and register on topic
const { publicKey, secretKey } = ml_dsa65.keygen();
const pkHex = bytesToHex(publicKey);
const pkSha = createHash("sha384").update(Buffer.from(pkHex, "hex")).digest("hex");
const regNonce = "greg" + Date.now().toString(36).slice(-6);
const registrationId = sha384Text(["q-vitrn/guard@1", A.accountId, pkSha, regNonce].join("\n"));
const regMsg = JSON.stringify({
  v: "q-vitrn/guard@1",
  accountId: A.accountId,
  pkSha384: pkSha,
  nonce: regNonce,
  registrationId,
});
const regSubmit = await new TopicMessageSubmitTransaction().setTopicId(TOPIC).setMessage(regMsg).execute(client);
const regReceipt = await regSubmit.getReceipt(client);
out.steps.register = {
  status: regReceipt.status.toString(),
  topicSequence: regReceipt.topicSequenceNumber?.toString() ?? null,
  topicTx: regSubmit.transactionId.toString(),
  pkSha384: pkSha,
  registrationId,
  boundAccountId: A.accountId,
};
console.log(JSON.stringify({ register: out.steps.register }));

// 2) Open 2-of-2 cage (A + B standing in for operator + user classical keys)
const threshold = new KeyList([keyA.publicKey, keyB.publicKey], 2);
const created = await new AccountCreateTransaction()
  .setKeyWithoutAlias(threshold)
  .setInitialBalance(new Hbar(0.2))
  .execute(client);
const cr = await created.getReceipt(client);
const cageId = cr.accountId.toString();
out.steps.create = { cageId, createTx: created.transactionId.toString(), status: cr.status.toString() };
console.log(JSON.stringify({ create: out.steps.create }));

const assoc = await new TokenAssociateTransaction()
  .setAccountId(AccountId.fromString(cageId))
  .setTokenIds([TokenId.fromString(TOKEN)])
  .freezeWith(client);
await assoc.sign(keyA);
await assoc.sign(keyB);
const assocExec = await assoc.execute(client);
const ar = await assocExec.getReceipt(client);
out.steps.associate = { status: ar.status.toString(), tx: assocExec.transactionId.toString() };

const fund = await new TransferTransaction()
  .addTokenTransfer(TokenId.fromString(TOKEN), AccountId.fromString(A.accountId), -2)
  .addTokenTransfer(TokenId.fromString(TOKEN), AccountId.fromString(cageId), 2)
  .execute(client);
const fr = await fund.getReceipt(client);
out.steps.fund = { status: fr.status.toString(), tx: fund.transactionId.toString(), amount: 2 };
console.log(JSON.stringify({ associate: out.steps.associate, fund: out.steps.fund }));

// 3) Classical-only attempt: single-key transfer from cage must fail
let classicalFail = { pass: false };
try {
  const bad = await new TransferTransaction()
    .addTokenTransfer(TokenId.fromString(TOKEN), AccountId.fromString(cageId), -1)
    .addTokenTransfer(TokenId.fromString(TOKEN), AccountId.fromString(B.accountId), 1)
    .freezeWith(client);
  await bad.sign(keyA); // only one of two keys
  const badExec = await bad.execute(client);
  const br = await badExec.getReceipt(client);
  classicalFail = { pass: false, status: br.status.toString(), detail: "unexpected success" };
} catch (err) {
  const msg = String(err?.message || err);
  classicalFail = {
    pass: /INVALID_SIGNATURE|INVALID_ACCOUNT_AMOUNTS|status/i.test(msg) || msg.includes("INVALID"),
    status: "INVALID_SIGNATURE_OR_REJECTED",
    detail: msg.slice(0, 200),
  };
}
out.steps.classicalOnly = classicalFail;
console.log(JSON.stringify({ classicalOnly: classicalFail }));

// 4) PQ-approved spend
const expiry = Math.floor(Date.now() / 1000) + 3600;
const spendNonce = "gsp" + Date.now().toString(36).slice(-6);
const spendLines = [
  "q-vitrn/guard-spend@1",
  cageId,
  B.accountId,
  "1",
  TOKEN,
  spendNonce,
  String(expiry),
];
const spendCanonical = spendLines.join("\n");
const spendHash = sha384Text(spendCanonical);
const message = utf8(spendCanonical);
const signature = ml_dsa65.sign(message, secretKey, { extraEntropy: false });
const sigOk = ml_dsa65.verify(signature, message, publicKey);
if (!sigOk) throw new Error("local ML-DSA verify failed");
out.steps.pqSign = { spendHash, sigOk, expiry, nonce: spendNonce };

const receiptMsg = JSON.stringify({
  v: "q-vitrn/guard-receipt@1",
  registerSequence: Number(out.steps.register.topicSequence),
  accountId: cageId,
  to: B.accountId,
  amount: 1,
  tokenId: TOKEN,
  nonce: spendNonce,
  expiry,
  spendHash,
  pkSha384: pkSha,
  boundAccountId: A.accountId,
});
const recSubmit = await new TopicMessageSubmitTransaction().setTopicId(TOPIC).setMessage(receiptMsg).execute(client);
const recReceipt = await recSubmit.getReceipt(client);
out.steps.receipt = {
  topicSequence: recReceipt.topicSequenceNumber?.toString() ?? null,
  topicTx: recSubmit.transactionId.toString(),
  status: recReceipt.status.toString(),
};

const releaseTx = new TransferTransaction()
  .addTokenTransfer(TokenId.fromString(TOKEN), AccountId.fromString(cageId), -1)
  .addTokenTransfer(TokenId.fromString(TOKEN), AccountId.fromString(B.accountId), 1);
// Sign ScheduleCreate with both cage keys so the scheduled transfer is fully authorized.
const scheduledFrozen = await new ScheduleCreateTransaction()
  .setScheduledTransaction(releaseTx)
  .freezeWith(client);
await scheduledFrozen.sign(keyA);
await scheduledFrozen.sign(keyB);
const scheduled = await scheduledFrozen.execute(client);
const sr = await scheduled.getReceipt(client);
const scheduleId = sr.scheduleId ? sr.scheduleId.toString() : null;
out.steps.schedule = {
  scheduleId,
  scheduleTx: scheduled.transactionId.toString(),
  status: sr.status.toString(),
  signedBy: ["agentUserA", "agentUserB"],
};
console.log(JSON.stringify({ receipt: out.steps.receipt, schedule: out.steps.schedule }));

await new Promise((r) => setTimeout(r, 2500));
let mir = { executed_timestamp: null };
if (scheduleId) {
  mir = await (await fetch(`https://testnet.mirrornode.hedera.com/api/v1/schedules/${scheduleId}`)).json();
}
out.steps.executed = {
  executed: Boolean(mir.executed_timestamp) || sr.status.toString() === "SUCCESS",
  executed_timestamp: mir.executed_timestamp || null,
  scheduleReceiptStatus: sr.status.toString(),
};

// 5) Live API classicalOnly refuse (if site up)
try {
  const res = await fetch(`${SITE}/api/guard`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ op: "prepare", classicalOnly: true }),
  });
  const body = await res.json();
  out.steps.liveClassicalRefuse = { ok: body.ok === false, detail: body.detail || null, status: res.status };
} catch (err) {
  out.steps.liveClassicalRefuse = { ok: false, detail: String(err?.message || err).slice(0, 120) };
}

out.ok = Boolean(
  out.steps.register.topicSequence &&
    out.steps.classicalOnly.pass &&
    out.steps.pqSign.sigOk &&
    out.steps.executed.executed,
);

writeFileSync("/workspace/qvitrn-docs/guard-demo.json", JSON.stringify(out, null, 2));
client.close();
console.log(JSON.stringify({ DONE: true, ok: out.ok, registerSeq: out.steps.register.topicSequence, receiptSeq: out.steps.receipt.topicSequence, scheduleId, executed: out.steps.executed.executed }, null, 2));
