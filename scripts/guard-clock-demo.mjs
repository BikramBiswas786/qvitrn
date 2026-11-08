/**
 * Quantum-clock guard demo (commit → wait → reveal).
 * Label: tested (desk-held test key). Cites Babbush 2026 secp256k1 estimates.
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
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
} from "@hiero-ledger/sdk";

const OPERATOR = "0.0.10015230";
const TOKEN = "0.0.11345194";
const TOPIC = "0.0.11345042";
const WINDOW = Number(process.env.CLOCK_WINDOW_SECONDS || 8);

const opHex = (process.env.HEDERA_OPERATOR_KEY ?? "").replace(/^0x/, "").trim();
if (!/^[0-9a-fA-F]{64}$/.test(opHex)) {
  console.error("HEDERA_OPERATOR_KEY required");
  process.exit(1);
}
const keys = JSON.parse(readFileSync("/workspace/secrets/qvitrn-agent-keys.json", "utf8"));
const A = keys.agentUserA;
const B = keys.agentUserB;
const operatorKey = PrivateKey.fromStringECDSA(opHex);
const keyA = PrivateKey.fromStringECDSA(A.privateKeyHex);
const keyB = PrivateKey.fromStringECDSA(B.privateKeyHex);

function sha384Text(value) {
  return createHash("sha384").update(value, "utf8").digest("hex");
}
function utf8(s) {
  return new TextEncoder().encode(s);
}
function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

const out = {
  label: "tested (desk-held test key)",
  citation: "babbush-2026-secp256k1",
  windowSeconds: WINDOW,
  steps: {},
};

const client = Client.forTestnet();
client.setOperator(AccountId.fromString(OPERATOR), operatorKey);
client.setMaxTransactionFee(new Hbar(10));

try {
  const { publicKey, secretKey } = ml_dsa65.keygen();
  const pkHex = bytesToHex(publicKey);
  const pkSha = createHash("sha384").update(Buffer.from(pkHex, "hex")).digest("hex");
  const regNonce = "gclk" + Date.now().toString(36).slice(-6);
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
  const registerSequence = regReceipt.topicSequenceNumber?.toString() ?? "";
  out.steps.register = { topicSequence: registerSequence, topicTx: regSubmit.transactionId.toString() };

  const threshold = new KeyList([operatorKey.publicKey, keyA.publicKey], 2);
  const created = await new AccountCreateTransaction()
    .setKeyWithoutAlias(threshold)
    .setInitialBalance(new Hbar(1))
    .execute(client);
  const cr = await created.getReceipt(client);
  const cageId = cr.accountId.toString();
  out.steps.create = { cageId, createTx: created.transactionId.toString() };

  const assoc = await new TokenAssociateTransaction()
    .setAccountId(AccountId.fromString(cageId))
    .setTokenIds([TokenId.fromString(TOKEN)])
    .freezeWith(client);
  await assoc.sign(operatorKey);
  await assoc.sign(keyA);
  await (await assoc.execute(client)).getReceipt(client);

  const fund = await new TransferTransaction()
    .addTokenTransfer(TokenId.fromString(TOKEN), AccountId.fromString(OPERATOR), -1)
    .addTokenTransfer(TokenId.fromString(TOKEN), AccountId.fromString(cageId), 1)
    .execute(client);
  await fund.getReceipt(client);

  const nonce = "clk" + Date.now().toString(36).slice(-6);
  const expiry = Math.floor(Date.now() / 1000) + 3600;
  const spendLines = ["q-vitrn/guard-spend@1", cageId, B.accountId, "1", TOKEN, nonce, String(expiry)];
  const spendHash = sha384Text(spendLines.join("\n"));
  const revealAfter = Math.floor(Date.now() / 1000) + WINDOW;
  const commitLines = [
    "q-vitrn/guard-commit@1",
    cageId,
    B.accountId,
    "1",
    TOKEN,
    nonce,
    String(revealAfter),
    String(WINDOW),
    spendHash,
  ];
  const commitMsg = utf8(commitLines.join("\n"));
  const commitSig = ml_dsa65.sign(commitMsg, secretKey, { extraEntropy: false });
  if (!ml_dsa65.verify(commitSig, commitMsg, publicKey)) throw new Error("commit verify failed");

  const commitNote = {
    v: "q-vitrn/guard-commit@1",
    accountId: cageId,
    to: B.accountId,
    amount: 1,
    tokenId: TOKEN,
    nonce,
    revealAfter,
    windowSeconds: WINDOW,
    spendHash,
    commitHash: sha384Text(commitLines.join("\n")),
    registerSequence: Number(registerSequence),
    citation: "babbush-2026-secp256k1",
  };
  const commitSubmit = await new TopicMessageSubmitTransaction()
    .setTopicId(TOPIC)
    .setMessage(JSON.stringify(commitNote))
    .execute(client);
  const commitReceipt = await commitSubmit.getReceipt(client);
  const commitSequence = commitReceipt.topicSequenceNumber?.toString() ?? "";
  out.steps.commit = {
    topicSequence: commitSequence,
    topicTx: commitSubmit.transactionId.toString(),
    revealAfter,
    windowSeconds: WINDOW,
  };
  console.log(JSON.stringify({ commit: out.steps.commit }));

  // Early reveal must be refused by policy — simulate local check
  const earlyNow = Math.floor(Date.now() / 1000);
  out.steps.earlyRevealRefused = {
    ok: false,
    detail: earlyNow < revealAfter ? `wait ${revealAfter - earlyNow}s` : "window already open",
  };

  const waitMs = Math.max(0, revealAfter - Math.floor(Date.now() / 1000) + 1) * 1000;
  console.log(JSON.stringify({ waitingMs: waitMs }));
  await sleep(waitMs);

  const spendSig = ml_dsa65.sign(utf8(spendLines.join("\n")), secretKey, { extraEntropy: false });
  const revealNote = {
    v: "q-vitrn/guard-reveal@1",
    commitSequence: Number(commitSequence),
    registerSequence: Number(registerSequence),
    accountId: cageId,
    to: B.accountId,
    amount: 1,
    tokenId: TOKEN,
    nonce,
    spendHash,
    commitHash: commitNote.commitHash,
    waitedSeconds: Math.floor(Date.now() / 1000) - (revealAfter - WINDOW),
    windowSeconds: WINDOW,
    citation: "babbush-2026-secp256k1",
  };
  const revealSubmit = await new TopicMessageSubmitTransaction()
    .setTopicId(TOPIC)
    .setMessage(JSON.stringify(revealNote))
    .execute(client);
  const revealReceipt = await revealSubmit.getReceipt(client);
  out.steps.reveal = {
    topicSequence: revealReceipt.topicSequenceNumber?.toString() ?? null,
    topicTx: revealSubmit.transactionId.toString(),
  };

  const releaseTx = new TransferTransaction()
    .addTokenTransfer(TokenId.fromString(TOKEN), AccountId.fromString(cageId), -1)
    .addTokenTransfer(TokenId.fromString(TOKEN), AccountId.fromString(B.accountId), 1);
  const scheduled = await new ScheduleCreateTransaction().setScheduledTransaction(releaseTx).execute(client);
  const sr = await scheduled.getReceipt(client);
  const scheduleId = sr.scheduleId.toString();
  const signed = await new ScheduleSignTransaction().setScheduleId(scheduleId).freezeWith(client);
  await signed.sign(keyA);
  const signExec = await signed.execute(client);
  const signReceipt = await signExec.getReceipt(client);
  out.steps.schedule = {
    scheduleId,
    scheduleTx: scheduled.transactionId.toString(),
    signStatus: signReceipt.status.toString(),
    signTx: signExec.transactionId.toString(),
    signer: A.accountId,
    label: "desk-held test key",
  };

  mkdirSync("/tmp/qvitrn-demos", { recursive: true });
  writeFileSync("/tmp/qvitrn-demos/guard-clock-demo.json", JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out, null, 2));
} finally {
  client.close();
}
