/**
 * I2 Bonded on-spend demo.
 * 1) Honest: commit + bond → wait → reveal → bond returned to spender
 * 2) Violation: commit + bond → equivocation evidence → bond slashed to challenger
 * Label: tested (desk-held test key). Economic deterrent — not Shor-proof.
 * Does not touch protected schedule/cage/vault ids.
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import {
  AccountId, AccountCreateTransaction, Client, Hbar, PrivateKey, KeyList,
  TokenAssociateTransaction, TokenId, TransferTransaction, ScheduleCreateTransaction,
  ScheduleSignTransaction, TopicMessageSubmitTransaction,
} from "@hiero-ledger/sdk";

const OPERATOR = "0.0.10015230";
const TOKEN = "0.0.11345194";
const TOPIC = "0.0.11345042";
const WINDOW = Number(process.env.CLOCK_WINDOW_SECONDS || 8);
const BOND = 2;

const opHex = (process.env.HEDERA_OPERATOR_KEY ?? "").replace(/^0x/, "").trim();
if (!/^[0-9a-fA-F]{64}$/.test(opHex)) { console.error("HEDERA_OPERATOR_KEY required"); process.exit(1); }
const keys = JSON.parse(readFileSync("/workspace/secrets/qvitrn-agent-keys.json", "utf8"));
const A = keys.agentUserA; // spender
const B = keys.agentUserB; // challenger / payee
const operatorKey = PrivateKey.fromStringECDSA(opHex);
const keyA = PrivateKey.fromStringECDSA(A.privateKeyHex);
const keyB = PrivateKey.fromStringECDSA(B.privateKeyHex);

const sha384Text = (v) => createHash("sha384").update(v, "utf8").digest("hex");
const utf8 = (s) => new TextEncoder().encode(s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const out = {
  label: "tested (desk-held test key)",
  invention: "I2",
  honesty: "economic-deterrent-not-shor-proof",
  windowSeconds: WINDOW,
  bondAmount: BOND,
  steps: {},
};

const client = Client.forTestnet();
client.setOperator(AccountId.fromString(OPERATOR), operatorKey);
client.setMaxTransactionFee(new Hbar(10));

async function openCage(owners, fundAmount) {
  const threshold = new KeyList(owners.map((k) => k.publicKey), 2);
  const created = await new AccountCreateTransaction().setKeyWithoutAlias(threshold).setInitialBalance(new Hbar(1)).execute(client);
  const cr = await created.getReceipt(client);
  const cageId = cr.accountId.toString();
  const assoc = await new TokenAssociateTransaction().setAccountId(AccountId.fromString(cageId)).setTokenIds([TokenId.fromString(TOKEN)]).freezeWith(client);
  for (const k of owners) await assoc.sign(k);
  await (await assoc.execute(client)).getReceipt(client);
  if (fundAmount > 0) {
    const fund = await new TransferTransaction()
      .addTokenTransfer(TokenId.fromString(TOKEN), AccountId.fromString(OPERATOR), -fundAmount)
      .addTokenTransfer(TokenId.fromString(TOKEN), AccountId.fromString(cageId), fundAmount)
      .execute(client);
    await fund.getReceipt(client);
  }
  return cageId;
}

async function scheduleMove(fromCage, toAccount, amount, signers) {
  const releaseTx = new TransferTransaction()
    .addTokenTransfer(TokenId.fromString(TOKEN), AccountId.fromString(fromCage), -amount)
    .addTokenTransfer(TokenId.fromString(TOKEN), AccountId.fromString(toAccount), amount);
  const scheduled = await new ScheduleCreateTransaction().setScheduledTransaction(releaseTx).execute(client);
  const sr = await scheduled.getReceipt(client);
  const scheduleId = sr.scheduleId.toString();
  const signed = await new ScheduleSignTransaction().setScheduleId(scheduleId).freezeWith(client);
  for (const k of signers) await signed.sign(k);
  const exec = await signed.execute(client);
  const receipt = await exec.getReceipt(client);
  return { scheduleId, status: receipt.status.toString(), tx: exec.transactionId.toString() };
}

try {
  const { publicKey, secretKey } = ml_dsa65.keygen();
  const pkHex = bytesToHex(publicKey);

  // ---------- Honest path ----------
  const spendCage = await openCage([operatorKey, keyA], 1);
  const nonce = "bndH" + Date.now().toString(36).slice(-6);
  const expiry = Math.floor(Date.now() / 1000) + 3600;
  const spendLines = ["q-vitrn/guard-spend@1", spendCage, B.accountId, "1", TOKEN, nonce, String(expiry)];
  const spendHash = sha384Text(spendLines.join("\n"));
  const revealAfter = Math.floor(Date.now() / 1000) + WINDOW;
  const commitLines = [
    "q-vitrn/guard-commit@1", spendCage, B.accountId, "1", TOKEN, nonce,
    String(revealAfter), String(WINDOW), spendHash,
  ];
  const commitHash = sha384Text(commitLines.join("\n"));
  const commitSig = ml_dsa65.sign(utf8(commitLines.join("\n")), secretKey, { extraEntropy: false });
  const commitNote = {
    v: "q-vitrn/guard-commit@1",
    accountId: spendCage, to: B.accountId, amount: 1, tokenId: TOKEN, nonce,
    revealAfter, windowSeconds: WINDOW, spendHash, commitHash,
    bonded: true, citation: "babbush-2026-secp256k1",
  };
  const commitSubmit = await new TopicMessageSubmitTransaction().setTopicId(TOPIC).setMessage(JSON.stringify(commitNote)).execute(client);
  const commitReceipt = await commitSubmit.getReceipt(client);
  const commitSequence = commitReceipt.topicSequenceNumber?.toString() ?? "";
  out.steps.honestCommit = { topicSequence: commitSequence, commitHash, spendCage };

  // Bond cage 2-of-2 operator + challenger (B)
  const bondCage = await openCage([operatorKey, keyB], BOND);
  const bondNonce = "bond" + Date.now().toString(36).slice(-5);
  const bondLines = [
    "q-vitrn/guard-bond@1", commitHash, bondCage, A.accountId, B.accountId, String(BOND), TOKEN, bondNonce,
  ];
  const bondHash = sha384Text(bondLines.join("\n"));
  const bondNote = {
    v: "q-vitrn/guard-bond@1",
    commitHash, bondCageId: bondCage, spender: A.accountId, challenger: B.accountId,
    bondAmount: BOND, tokenId: TOKEN, nonce: bondNonce, bondHash,
    honesty: "bonded-on-spend-economic-deterrent",
  };
  const bondSubmit = await new TopicMessageSubmitTransaction().setTopicId(TOPIC).setMessage(JSON.stringify(bondNote)).execute(client);
  const bondReceipt = await bondSubmit.getReceipt(client);
  out.steps.honestBond = {
    topicSequence: bondReceipt.topicSequenceNumber?.toString() ?? null,
    bondCageId: bondCage, bondHash, topicTx: bondSubmit.transactionId.toString(),
  };

  const waitMs = Math.max(0, revealAfter - Math.floor(Date.now() / 1000) + 1) * 1000;
  await sleep(waitMs);

  const spendSig = ml_dsa65.sign(utf8(spendLines.join("\n")), secretKey, { extraEntropy: false });
  const revealNote = {
    v: "q-vitrn/guard-reveal@1",
    commitSequence: Number(commitSequence),
    accountId: spendCage, to: B.accountId, amount: 1, tokenId: TOKEN, nonce,
    spendHash, commitHash, windowSeconds: WINDOW, bonded: true,
  };
  const revealSubmit = await new TopicMessageSubmitTransaction().setTopicId(TOPIC).setMessage(JSON.stringify(revealNote)).execute(client);
  const revealReceipt = await revealSubmit.getReceipt(client);
  const revealSequence = revealReceipt.topicSequenceNumber?.toString() ?? "";
  out.steps.honestReveal = { topicSequence: revealSequence, nobleOk: ml_dsa65.verify(spendSig, utf8(spendLines.join("\n")), publicKey) };

  // Spend schedule from spend cage
  out.steps.honestSpendSchedule = await scheduleMove(spendCage, B.accountId, 1, [keyA]);

  // Return bond to spender
  const returned = await scheduleMove(bondCage, A.accountId, BOND, [keyB, operatorKey]);
  const returnNote = {
    v: "q-vitrn/guard-bond-return@1",
    bondHash, bondCageId: bondCage, spender: A.accountId, bondAmount: BOND,
    revealSequence: Number(revealSequence), scheduleId: returned.scheduleId,
    honesty: "bond-returned-honest-reveal",
  };
  const returnSubmit = await new TopicMessageSubmitTransaction().setTopicId(TOPIC).setMessage(JSON.stringify(returnNote)).execute(client);
  const returnReceipt = await returnSubmit.getReceipt(client);
  out.steps.honestBondReturn = {
    topicSequence: returnReceipt.topicSequenceNumber?.toString() ?? null,
    ...returned,
    topicTx: returnSubmit.transactionId.toString(),
  };

  // ---------- Violation / slash path (equivocation) ----------
  const violCage = await openCage([operatorKey, keyA], 0); // no spend fund needed
  const vNonce = "bndV" + Date.now().toString(36).slice(-6);
  const spendHashA = sha384Text(["q-vitrn/guard-spend@1", violCage, B.accountId, "1", TOKEN, vNonce, String(expiry)].join("\n"));
  const spendHashB = sha384Text(["q-vitrn/guard-spend@1", violCage, A.accountId, "1", TOKEN, vNonce, String(expiry)].join("\n"));
  const revealAfterV = Math.floor(Date.now() / 1000) + 60;
  const commitHashV = sha384Text([
    "q-vitrn/guard-commit@1", violCage, B.accountId, "1", TOKEN, vNonce,
    String(revealAfterV), "60", spendHashA,
  ].join("\n"));
  const commitNoteV = {
    v: "q-vitrn/guard-commit@1",
    accountId: violCage, to: B.accountId, amount: 1, tokenId: TOKEN, nonce: vNonce,
    revealAfter: revealAfterV, windowSeconds: 60, spendHash: spendHashA, commitHash: commitHashV,
    bonded: true, citation: "babbush-2026-secp256k1",
  };
  const cSubV = await new TopicMessageSubmitTransaction().setTopicId(TOPIC).setMessage(JSON.stringify(commitNoteV)).execute(client);
  const cRecV = await cSubV.getReceipt(client);

  const bondCageV = await openCage([operatorKey, keyB], BOND);
  const bondNonceV = "bsl" + Date.now().toString(36).slice(-5);
  const bondHashV = sha384Text([
    "q-vitrn/guard-bond@1", commitHashV, bondCageV, A.accountId, B.accountId, String(BOND), TOKEN, bondNonceV,
  ].join("\n"));
  const bondNoteV = {
    v: "q-vitrn/guard-bond@1",
    commitHash: commitHashV, bondCageId: bondCageV, spender: A.accountId, challenger: B.accountId,
    bondAmount: BOND, tokenId: TOKEN, nonce: bondNonceV, bondHash: bondHashV,
    honesty: "bonded-on-spend-economic-deterrent",
  };
  const bSubV = await new TopicMessageSubmitTransaction().setTopicId(TOPIC).setMessage(JSON.stringify(bondNoteV)).execute(client);
  const bRecV = await bSubV.getReceipt(client);

  // Equivocating second commit (same nonce, different spendHash)
  const commitHashV2 = sha384Text([
    "q-vitrn/guard-commit@1", violCage, A.accountId, "1", TOKEN, vNonce,
    String(revealAfterV), "60", spendHashB,
  ].join("\n"));
  const commitNoteV2 = {
    v: "q-vitrn/guard-commit@1",
    accountId: violCage, to: A.accountId, amount: 1, tokenId: TOKEN, nonce: vNonce,
    revealAfter: revealAfterV, windowSeconds: 60, spendHash: spendHashB, commitHash: commitHashV2,
    bonded: true, equivocationProbe: true,
  };
  const cSubV2 = await new TopicMessageSubmitTransaction().setTopicId(TOPIC).setMessage(JSON.stringify(commitNoteV2)).execute(client);
  const cRecV2 = await cSubV2.getReceipt(client);

  out.steps.violationCommits = {
    first: { topicSequence: cRecV.topicSequenceNumber?.toString() ?? null, spendHash: spendHashA },
    second: { topicSequence: cRecV2.topicSequenceNumber?.toString() ?? null, spendHash: spendHashB },
    bondSequence: bRecV.topicSequenceNumber?.toString() ?? null,
    equivocation: spendHashA !== spendHashB,
  };

  const slashed = await scheduleMove(bondCageV, B.accountId, BOND, [keyB, operatorKey]);
  const slashNote = {
    v: "q-vitrn/guard-slash@1",
    bondHash: bondHashV, bondCageId: bondCageV, challenger: B.accountId, bondAmount: BOND,
    reason: "equivocation",
    evidence: {
      a: { accountId: violCage, nonce: vNonce, spendHash: spendHashA },
      b: { accountId: violCage, nonce: vNonce, spendHash: spendHashB },
    },
    scheduleId: slashed.scheduleId,
    honesty: "bond-slashed-to-challenger",
  };
  const slashSubmit = await new TopicMessageSubmitTransaction().setTopicId(TOPIC).setMessage(JSON.stringify(slashNote)).execute(client);
  const slashReceipt = await slashSubmit.getReceipt(client);
  out.steps.violationSlash = {
    topicSequence: slashReceipt.topicSequenceNumber?.toString() ?? null,
    ...slashed,
    topicTx: slashSubmit.transactionId.toString(),
    challenger: B.accountId,
  };

  // unused but keep lint calm
  void pkHex; void commitSig;
} finally {
  client.close();
}

mkdirSync("/tmp/qvitrn-demos", { recursive: true });
writeFileSync("/tmp/qvitrn-demos/guard-bond-demo.json", JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
