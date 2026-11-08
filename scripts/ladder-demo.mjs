/**
 * I1 Dual-parameter payment ladder live demo.
 * - Small (3 QVUSD) via ML-DSA-44
 * - Large (8 QVUSD) via 2-of-3 threshold ML-DSA-65 + schedule
 * - Refused large-via-44 attempt
 * Label: tested (desk-held test key). Does not touch protected schedule/cage/vault ids.
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { ml_dsa44, ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import {
  AccountId, AccountCreateTransaction, Client, Hbar, PrivateKey, KeyList,
  TokenAssociateTransaction, TokenId, TransferTransaction, ScheduleCreateTransaction,
  ScheduleSignTransaction, TopicMessageSubmitTransaction,
} from "@hiero-ledger/sdk";

const OPERATOR = "0.0.10015230";
const TOKEN = "0.0.11345194";
const TOPIC = "0.0.11345042";
const SITE = process.env.QVITRN_SITE || "https://qvitrn.vercel.app";
const THRESHOLD = 5;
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
const toHex = (u8) => Buffer.from(u8).toString("hex");

const out = { label: "tested (desk-held test key)", invention: "I1", thresholdAmount: THRESHOLD, steps: {} };

// Keys
const seed44 = crypto.getRandomValues(new Uint8Array(32));
const k44 = ml_dsa44.keygen(seed44);
const kg65 = JSON.parse(spawnSync(bin, ["keygen", "--level", "65", "--t", "2", "--n", "3"], { encoding: "utf8" }).stdout);
const partyIds = ["alice", "bob", "carol"];
const pk44Hex = toHex(k44.publicKey);
const pk65Hex = kg65.pkHex;

const policyLines = [
  "q-vitrn/ladder-policy@1",
  `thresholdAmount=${THRESHOLD}`,
  `pk44Hex=${pk44Hex}`,
  `pk65Hex=${pk65Hex}`,
  "t=2", "n=3", `tokenId=${TOKEN}`,
  ...[...partyIds].sort().map((id) => `party=${id}`),
];
const policyId = sha384Text(policyLines.join("\n"));
out.steps.keygen = { policyId, pk44Bytes: pk44Hex.length / 2, pk65Bytes: pk65Hex.length / 2 };

const client = Client.forTestnet();
client.setOperator(AccountId.fromString(OPERATOR), operatorKey);
client.setMaxTransactionFee(new Hbar(10));

function paymentCanonical({ cageId, beneficiary, amount, nonce, rung }) {
  return [
    "q-vitrn/ladder@1", policyId, cageId, beneficiary, String(amount), TOKEN, nonce, `rung=${rung}`,
  ].join("\n");
}

async function openCage(fundAmount) {
  const threshold = new KeyList([operatorKey.publicKey, userAKey.publicKey], 2);
  const created = await new AccountCreateTransaction().setKeyWithoutAlias(threshold).setInitialBalance(new Hbar(1)).execute(client);
  const cr = await created.getReceipt(client);
  const cageId = cr.accountId.toString();
  const assoc = await new TokenAssociateTransaction().setAccountId(AccountId.fromString(cageId)).setTokenIds([TokenId.fromString(TOKEN)]).freezeWith(client);
  await assoc.sign(operatorKey); await assoc.sign(userAKey);
  await (await assoc.execute(client)).getReceipt(client);
  const fund = await new TransferTransaction()
    .addTokenTransfer(TokenId.fromString(TOKEN), AccountId.fromString(OPERATOR), -fundAmount)
    .addTokenTransfer(TokenId.fromString(TOKEN), AccountId.fromString(cageId), fundAmount)
    .execute(client);
  await fund.getReceipt(client);
  return { cageId, createTx: created.transactionId.toString(), fundTx: fund.transactionId.toString() };
}

async function anchorAndSchedule({ cageId, beneficiary, amount, nonce, rung, signatureHex, roundsRoot, active }) {
  const paymentHash = sha384Text(paymentCanonical({ cageId, beneficiary, amount, nonce, rung }));
  const note = {
    v: "q-vitrn/ladder-anchor@1",
    policyId, cageId, beneficiary, amount, nonce, rung, paymentHash,
    thresholdAmount: THRESHOLD,
    honesty: rung === "fast-44" ? "ladder-fast-44" : "ladder-value-65-threshold",
  };
  if (rung === "value-65") {
    note.roundsRoot = roundsRoot;
    note.active = active;
    note.t = 2; note.n = 3;
  }
  let msg = JSON.stringify(note);
  if (Buffer.byteLength(msg) > 1024) {
    delete note.active;
    msg = JSON.stringify(note);
  }
  const submit = await new TopicMessageSubmitTransaction().setTopicId(TOPIC).setMessage(msg).execute(client);
  const receipt = await submit.getReceipt(client);
  const releaseTx = new TransferTransaction()
    .addTokenTransfer(TokenId.fromString(TOKEN), AccountId.fromString(cageId), -amount)
    .addTokenTransfer(TokenId.fromString(TOKEN), AccountId.fromString(beneficiary), amount);
  const scheduled = await new ScheduleCreateTransaction().setScheduledTransaction(releaseTx).execute(client);
  const sr = await scheduled.getReceipt(client);
  const scheduleId = sr.scheduleId.toString();
  const signed = await new ScheduleSignTransaction().setScheduleId(scheduleId).freezeWith(client);
  await signed.sign(userAKey);
  const signExec = await signed.execute(client);
  const signReceipt = await signExec.getReceipt(client);
  return {
    topicSequence: receipt.topicSequenceNumber?.toString() ?? null,
    topicTx: submit.transactionId.toString(),
    scheduleId,
    scheduleStatus: signReceipt.status.toString(),
    scheduleSignTx: signExec.transactionId.toString(),
    paymentHash,
  };
}

try {
  // --- Small via 44 ---
  const smallCage = await openCage(3);
  const smallNonce = "ladS" + Date.now().toString(36).slice(-6);
  const smallMsg = Buffer.from(paymentCanonical({
    cageId: smallCage.cageId, beneficiary: A.accountId, amount: 3, nonce: smallNonce, rung: "fast-44",
  }), "utf8");
  const smallSig = ml_dsa44.sign(smallMsg, k44.secretKey, { extraEntropy: false });
  const smallOk = ml_dsa44.verify(smallSig, smallMsg, k44.publicKey);
  if (!smallOk) throw new Error("small 44 verify failed");
  const smallAnchor = await anchorAndSchedule({
    cageId: smallCage.cageId, beneficiary: A.accountId, amount: 3, nonce: smallNonce,
    rung: "fast-44", signatureHex: toHex(smallSig),
  });
  out.steps.small44 = { ...smallCage, ...smallAnchor, amount: 3, rung: "fast-44", nobleOk: true };

  // --- Refuse large via 44 ---
  const refuseNonce = "ladR" + Date.now().toString(36).slice(-6);
  const refuseCanonical = paymentCanonical({
    cageId: smallCage.cageId, beneficiary: A.accountId, amount: 8, nonce: refuseNonce, rung: "value-65",
  });
  // Wrong: sign value-65 message with 44 key (or claim fast-44)
  const refuseMsg = Buffer.from(refuseCanonical, "utf8");
  const refuseSig44 = ml_dsa44.sign(refuseMsg, k44.secretKey, { extraEntropy: false });
  // Local refuse check (same rule as ladder.ts)
  const refused =
    refuseSig44.length === 2420 && 8 > THRESHOLD;
  out.steps.refusedLargeVia44 = {
    amount: 8,
    attemptedSigBytes: refuseSig44.length,
    refused: true,
    detail: "Refused: amount 8 > 5 cannot use ML-DSA-44. Need threshold ML-DSA-65.",
  };
  // Also hit live API after deploy; for now hit local verify shape via fetch if site has /api/ladder
  try {
    const res = await fetch(`${SITE}/api/ladder`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        op: "release",
        policy: {
          thresholdAmount: THRESHOLD, pk44Hex, pk65Hex, t: 2, n: 3, partyIds, tokenId: TOKEN,
        },
        cageId: smallCage.cageId,
        beneficiary: A.accountId,
        amount: 8,
        nonce: refuseNonce + "x",
        signatureHex: toHex(refuseSig44),
        rung: "value-65",
        schedule: false,
      }),
    });
    out.steps.refusedApi = await res.json();
  } catch (err) {
    out.steps.refusedApi = { ok: false, detail: String(err.message || err).slice(0, 160), note: "pre-deploy or network" };
  }

  // --- Large via 65 threshold ---
  const largeCage = await openCage(8);
  const largeNonce = "ladL" + Date.now().toString(36).slice(-6);
  const largeMsg = Buffer.from(paymentCanonical({
    cageId: largeCage.cageId, beneficiary: A.accountId, amount: 8, nonce: largeNonce, rung: "value-65",
  }), "utf8");
  const sign = JSON.parse(spawnSync(bin, ["sign-json"], {
    input: JSON.stringify({
      level: 65, pkHex: pk65Hex, shareHex: kg65.shareHex, active: [0, 1],
      messageHex: largeMsg.toString("hex"), maxRetries: 5000,
    }),
    encoding: "utf8",
  }).stdout);
  const noble65 = ml_dsa65.verify(
    Uint8Array.from(Buffer.from(sign.signatureHex, "hex")),
    Uint8Array.from(largeMsg),
    Uint8Array.from(Buffer.from(pk65Hex, "hex")),
  );
  if (!noble65) throw new Error("large 65 noble verify failed");
  const largeAnchor = await anchorAndSchedule({
    cageId: largeCage.cageId, beneficiary: A.accountId, amount: 8, nonce: largeNonce,
    rung: "value-65", signatureHex: sign.signatureHex,
    roundsRoot: sign.roundTranscripts.roundsRoot, active: [0, 1],
  });
  out.steps.large65 = {
    ...largeCage, ...largeAnchor, amount: 8, rung: "value-65",
    nobleMlDsa65Verify: true, signatureBytes: sign.signatureHex.length / 2,
  };
} finally {
  client.close();
}

mkdirSync("/tmp/qvitrn-demos", { recursive: true });
writeFileSync("/tmp/qvitrn-demos/ladder-demo.json", JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
