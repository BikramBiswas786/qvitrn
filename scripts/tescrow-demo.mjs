import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import {
  AccountId, AccountCreateTransaction, Client, Hbar, PrivateKey, KeyList,
  TokenAssociateTransaction, TokenId, TransferTransaction, ScheduleCreateTransaction,
  TopicMessageSubmitTransaction, Transaction,
} from "@hiero-ledger/sdk";

const OPERATOR = "0.0.10015230";
const TOKEN = "0.0.11345194";
const TOPIC = "0.0.11345042";
const SITE = "https://qvitrn.vercel.app";
const keys = JSON.parse(readFileSync("/workspace/secrets/qvitrn-agent-keys.json", "utf8"));
const A = keys.agentUserA;
const operatorKey = PrivateKey.fromStringECDSA(process.env.HEDERA_OPERATOR_KEY.replace(/^0x/, "").trim());
const userAKey = PrivateKey.fromStringECDSA(A.privateKeyHex);

function sha384Text(value) {
  return createHash("sha384").update(value, "utf8").digest("hex");
}
function utf8(s) { return new TextEncoder().encode(s); }

const mldsa = ["alice", "bob", "carol"].map((id) => {
  const { publicKey, secretKey } = ml_dsa65.keygen();
  return { id, publicKey, secretKey, pkHex: bytesToHex(publicKey) };
});

const policyLines = [
  "q-vitrn/tescrow-policy@1",
  "k=2",
  "m=3",
  `tokenId=${TOKEN}`,
  ...[...mldsa].sort((a, b) => (a.id < b.id ? -1 : 1)).map((p) => `${p.id}:${p.pkHex}`),
];
const policyId = sha384Text(policyLines.join("\n"));
console.log(JSON.stringify({ policyId, parties: mldsa.map((p) => p.id) }));

const client = Client.forTestnet();
client.setOperator(AccountId.fromString(OPERATOR), operatorKey);
client.setMaxTransactionFee(new Hbar(10));

const threshold = new KeyList([operatorKey.publicKey, userAKey.publicKey], 2);
const created = await new AccountCreateTransaction()
  .setKeyWithoutAlias(threshold)
  .setInitialBalance(new Hbar(1))
  .execute(client);
const cr = await created.getReceipt(client);
const cageId = cr.accountId.toString();
console.log(JSON.stringify({ cageId, createTx: created.transactionId.toString() }));

const assoc = await new TokenAssociateTransaction()
  .setAccountId(AccountId.fromString(cageId))
  .setTokenIds([TokenId.fromString(TOKEN)])
  .freezeWith(client);
await assoc.sign(operatorKey);
await assoc.sign(userAKey);
const assocExec = await assoc.execute(client);
const ar = await assocExec.getReceipt(client);
console.log(JSON.stringify({ associate: ar.status.toString(), tx: assocExec.transactionId.toString() }));

const fund = await new TransferTransaction()
  .addTokenTransfer(TokenId.fromString(TOKEN), AccountId.fromString(OPERATOR), -1)
  .addTokenTransfer(TokenId.fromString(TOKEN), AccountId.fromString(cageId), 1)
  .execute(client);
const fr = await fund.getReceipt(client);
console.log(JSON.stringify({ fund: fr.status.toString(), tx: fund.transactionId.toString() }));

const nonce = "tescrow" + Date.now().toString(36).slice(-6);
const releaseLines = ["q-vitrn/tescrow@1", policyId, cageId, A.accountId, "1", TOKEN, nonce];
const message = utf8(releaseLines.join("\n"));
const releaseHash = sha384Text(releaseLines.join("\n"));
const approvals = mldsa.slice(0, 2).map((p) => {
  const sig = ml_dsa65.sign(message, p.secretKey, { extraEntropy: false });
  const ok = ml_dsa65.verify(sig, message, p.publicKey);
  if (!ok) throw new Error("local verify failed for " + p.id);
  return { partyId: p.id, signatureHex: bytesToHex(sig) };
});
const approvalsBody = [...approvals]
  .sort((a, b) => (a.partyId < b.partyId ? -1 : 1))
  .map((a) => `${a.partyId}:${a.signatureHex}`)
  .join("\n");
const approvalsHash = sha384Text(`q-vitrn/tescrow@1/approvals\n${approvalsBody}`);
console.log(JSON.stringify({ quorum: "pass", approvalsHash, releaseHash, accepted: approvals.map((a) => a.partyId) }));

const anchor = {
  v: "q-vitrn/tescrow-anchor@1",
  policyId,
  cageId,
  beneficiary: A.accountId,
  amount: 1,
  nonce,
  approvalsHash,
  releaseHash,
  k: 2,
  m: 3,
  parties: approvals.map((a) => a.partyId),
  honesty: "ml-dsa-multisig-aggregation",
};
const topicSubmit = await new TopicMessageSubmitTransaction()
  .setTopicId(TOPIC)
  .setMessage(JSON.stringify(anchor))
  .execute(client);
const tr = await topicSubmit.getReceipt(client);
const topicSequence = tr.topicSequenceNumber?.toString() ?? null;
console.log(JSON.stringify({ topic: tr.status.toString(), topicTx: topicSubmit.transactionId.toString(), topicSequence }));

const releaseTx = new TransferTransaction()
  .addTokenTransfer(TokenId.fromString(TOKEN), AccountId.fromString(cageId), -1)
  .addTokenTransfer(TokenId.fromString(TOKEN), AccountId.fromString(A.accountId), 1);
const scheduled = await new ScheduleCreateTransaction()
  .setScheduledTransaction(releaseTx)
  .execute(client);
const sr = await scheduled.getReceipt(client);
const scheduleId = sr.scheduleId.toString();
console.log(JSON.stringify({ scheduleId, scheduleTx: scheduled.transactionId.toString(), status: sr.status.toString() }));

async function api(path, body) {
  const res = await fetch(`${SITE}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return res.json();
}
async function signHex(transactionHex, privHex) {
  const key = PrivateKey.fromStringECDSA(privHex);
  const tx = Transaction.fromBytes(Buffer.from(transactionHex, "hex"));
  const signed = await tx.sign(key);
  return Buffer.from(signed.toBytes()).toString("hex");
}

const prep = await api("/api/relay", { op: "scheduleSignPrepare", scheduleId, payer: A.accountId });
let cosign;
if (!prep.ok) cosign = { pass: false, detail: prep.detail };
else {
  const signed = await signHex(prep.transactionHex, A.privateKeyHex);
  const sub = await api("/api/relay", { op: "scheduleSignSubmit", transactionHex: signed });
  cosign = { pass: !!sub.ok, transactionId: sub.transactionId || null, status: sub.status || null, detail: sub.detail || null };
}
console.log(JSON.stringify({ cosign }));
await new Promise((r) => setTimeout(r, 2500));
const mir = await (await fetch(`https://testnet.mirrornode.hedera.com/api/v1/schedules/${scheduleId}`)).json();
console.log(JSON.stringify({ scheduleMirror: { executed: Boolean(mir.executed_timestamp), executed_timestamp: mir.executed_timestamp || null } }));

const out = {
  policyId, cageId,
  createTx: created.transactionId.toString(),
  associateTx: assocExec.transactionId.toString(),
  fundTx: fund.transactionId.toString(),
  topicSequence, topicTx: topicSubmit.transactionId.toString(),
  scheduleId, scheduleTx: scheduled.transactionId.toString(),
  approvalsHash, releaseHash,
  acceptedPartyIds: approvals.map((a) => a.partyId),
  cosign,
  scheduleExecuted: Boolean(mir.executed_timestamp),
  label: "tested (desk-held key)",
  honesty: "ml-dsa-multisig-aggregation",
};
writeFileSync("/workspace/qvitrn-docs/tescrow-demo.json", JSON.stringify(out, null, 2));
client.close();
console.log("DONE");
