/**
 * Live Relayer-TSaaS demo at ML-DSA-65. Label: tested (desk-held test key).
 * Does not touch 0.0.11353344, schedule 0.0.11358624, cage 0.0.11357853, vault 0.0.11354662.
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import {
  AccountId, AccountCreateTransaction, Client, Hbar, PrivateKey, KeyList,
  TokenAssociateTransaction, TokenId, TransferTransaction, ScheduleCreateTransaction,
  ScheduleSignTransaction, TopicMessageSubmitTransaction,
} from "@hiero-ledger/sdk";

const OPERATOR = "0.0.10015230";
const TOKEN = "0.0.11345194";
const TOPIC = "0.0.11345042";
const SITE = process.env.QVITRN_SITE || "https://qvitrn.vercel.app";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const bin = join(root, "scripts/bin/qvitrn-threshold-mldsa-go");

if (!existsSync(bin)) { console.error("missing Go CLI"); process.exit(1); }
const opHex = (process.env.HEDERA_OPERATOR_KEY ?? "").replace(/^0x/, "").trim();
if (!/^[0-9a-fA-F]{64}$/.test(opHex)) { console.error("HEDERA_OPERATOR_KEY required"); process.exit(1); }

const keys = JSON.parse(readFileSync("/workspace/secrets/qvitrn-agent-keys.json", "utf8"));
const A = keys.agentUserA;
const operatorKey = PrivateKey.fromStringECDSA(opHex);
const userAKey = PrivateKey.fromStringECDSA(A.privateKeyHex);
const sha384Text = (v) => createHash("sha384").update(v, "utf8").digest("hex");

const out = { label: "tested (desk-held test key)", level: 65, steps: {} };
const kg = JSON.parse(spawnSync(bin, ["keygen", "--level", "65", "--t", "2", "--n", "3"], { encoding: "utf8" }).stdout);
const partyIds = ["alice", "bob", "carol"];
const policyLines = [
  "q-vitrn/tthreshold-policy@1", "scheme=threshold-ml-dsa-65", "level=65", "t=2", "n=3",
  `pkHex=${kg.pkHex}`, `tokenId=${TOKEN}`, ...[...partyIds].sort().map((id) => `party=${id}`),
];
const policyId = sha384Text(policyLines.join("\n"));
out.steps.keygen = { policyId, pkBytes: kg.pkHex.length / 2, level: 65 };

const client = Client.forTestnet();
client.setOperator(AccountId.fromString(OPERATOR), operatorKey);
client.setMaxTransactionFee(new Hbar(10));

try {
  const threshold = new KeyList([operatorKey.publicKey, userAKey.publicKey], 2);
  const created = await new AccountCreateTransaction().setKeyWithoutAlias(threshold).setInitialBalance(new Hbar(1)).execute(client);
  const cr = await created.getReceipt(client);
  const cageId = cr.accountId.toString();
  out.steps.create = { cageId, createTx: created.transactionId.toString() };

  const assoc = await new TokenAssociateTransaction().setAccountId(AccountId.fromString(cageId)).setTokenIds([TokenId.fromString(TOKEN)]).freezeWith(client);
  await assoc.sign(operatorKey); await assoc.sign(userAKey);
  await (await assoc.execute(client)).getReceipt(client);

  const fund = await new TransferTransaction()
    .addTokenTransfer(TokenId.fromString(TOKEN), AccountId.fromString(OPERATOR), -1)
    .addTokenTransfer(TokenId.fromString(TOKEN), AccountId.fromString(cageId), 1)
    .execute(client);
  await fund.getReceipt(client);

  const nonce = "t65" + Date.now().toString(36).slice(-6);
  const releaseLines = ["q-vitrn/tthreshold@1", policyId, cageId, A.accountId, "1", TOKEN, nonce];
  const message = Buffer.from(releaseLines.join("\n"), "utf8");
  const messageHex = message.toString("hex");
  const sessionId = "s65" + Date.now().toString(36).slice(-8);

  const sign = JSON.parse(spawnSync(bin, ["sign-json"], {
    input: JSON.stringify({ level: 65, pkHex: kg.pkHex, shareHex: kg.shareHex, active: [0, 1], messageHex, maxRetries: 5000 }),
    encoding: "utf8",
  }).stdout);
  const nobleOk = ml_dsa65.verify(
    Uint8Array.from(Buffer.from(sign.signatureHex, "hex")),
    Uint8Array.from(message),
    Uint8Array.from(Buffer.from(kg.pkHex, "hex")),
  );
  if (!nobleOk) throw new Error("noble ml_dsa65.verify failed");
  out.steps.sign = { active: [0, 1], roundsRoot: sign.roundTranscripts.roundsRoot, nobleMlDsa65Verify: true, signatureBytes: sign.signatureHex.length / 2 };

  const roundSeqs = [];
  for (const [round, key] of [[1, "round1Hash"], [2, "round2Hash"], [3, "round3Hash"]]) {
    const note = { v: "q-vitrn/tthreshold-round@1", policyId, sessionId, round, roundHash: sign.roundTranscripts[key], level: 65, honesty: "relayer-round-digest-only" };
    const submit = await new TopicMessageSubmitTransaction().setTopicId(TOPIC).setMessage(JSON.stringify(note)).execute(client);
    const receipt = await submit.getReceipt(client);
    roundSeqs.push({ round, topicSequence: receipt.topicSequenceNumber?.toString() ?? null, topicTx: submit.transactionId.toString() });
  }
  out.steps.rounds = roundSeqs;

  const anchor = {
    v: "q-vitrn/tthreshold-anchor@1", policyId, cageId, beneficiary: A.accountId, amount: 1, nonce,
    releaseHash: sha384Text(releaseLines.join("\n")), roundsRoot: sign.roundTranscripts.roundsRoot,
    active: [0, 1], t: 2, n: 3, level: 65, scheme: "threshold-ml-dsa-65", sessionId,
    honesty: "threshold-ml-dsa-65-mithril",
  };
  let anchorMsg = JSON.stringify(anchor);
  if (Buffer.byteLength(anchorMsg) > 1024) {
    delete anchor.sessionId;
    anchorMsg = JSON.stringify(anchor);
  }
  const anchorSubmit = await new TopicMessageSubmitTransaction().setTopicId(TOPIC).setMessage(anchorMsg).execute(client);
  const anchorReceipt = await anchorSubmit.getReceipt(client);
  out.steps.anchor = { topicSequence: anchorReceipt.topicSequenceNumber?.toString() ?? null, topicTx: anchorSubmit.transactionId.toString() };

  const releaseTx = new TransferTransaction()
    .addTokenTransfer(TokenId.fromString(TOKEN), AccountId.fromString(cageId), -1)
    .addTokenTransfer(TokenId.fromString(TOKEN), AccountId.fromString(A.accountId), 1);
  const scheduled = await new ScheduleCreateTransaction().setScheduledTransaction(releaseTx).execute(client);
  const sr = await scheduled.getReceipt(client);
  const scheduleId = sr.scheduleId.toString();
  const signed = await new ScheduleSignTransaction().setScheduleId(scheduleId).freezeWith(client);
  await signed.sign(userAKey);
  const signExec = await signed.execute(client);
  const signReceipt = await signExec.getReceipt(client);
  out.steps.scheduleSign = { scheduleId, status: signReceipt.status.toString(), tx: signExec.transactionId.toString(), signer: A.accountId, label: "desk-held test key" };

  // Live API verify (no schedule)
  try {
    const res = await fetch(`${SITE}/api/tthreshold`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({
        op: "release",
        policy: { t: 2, n: 3, level: 65, pkHex: kg.pkHex, partyIds, tokenId: TOKEN },
        cageId, beneficiary: A.accountId, amount: 1, nonce: nonce + "api",
        signatureHex: sign.signatureHex, active: [0, 1], rounds: sign.roundTranscripts, schedule: false,
      }),
    });
    out.steps.api = await res.json();
  } catch (err) {
    out.steps.api = { ok: false, detail: String(err.message || err).slice(0, 200) };
  }

  mkdirSync("/tmp/qvitrn-demos", { recursive: true });
  writeFileSync("/tmp/qvitrn-demos/tthreshold65-demo.json", JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out, null, 2));
} finally {
  client.close();
}
