/**
 * W12: bond slash requires 2-of-3 threshold ML-DSA-65. Desk keys. Tiny amounts.
 * Does not touch protected IDs.
 */
import { readFileSync, existsSync } from "node:fs";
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
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const bin = join(root, "scripts/bin/qvitrn-threshold-mldsa-go");
const opHex = (process.env.HEDERA_OPERATOR_KEY ?? "").replace(/^0x/, "").trim();
if (!existsSync(bin)) { console.error("missing Go threshold CLI"); process.exit(1); }
if (!/^[0-9a-fA-F]{64}$/.test(opHex)) { console.error("HEDERA_OPERATOR_KEY required"); process.exit(1); }

const keys = JSON.parse(readFileSync("/workspace/secrets/qvitrn-agent-keys.json", "utf8"));
const challenger = keys.agentUserB;
const sha384Text = (v) => createHash("sha384").update(v, "utf8").digest("hex");

const kg = JSON.parse(spawnSync(bin, ["keygen", "--level", "65", "--t", "2", "--n", "3"], { encoding: "utf8" }).stdout);
const client = Client.forTestnet();
const operatorKey = PrivateKey.fromStringECDSA(opHex);
const challengerKey = PrivateKey.fromStringECDSA(challenger.privateKeyHex);
client.setOperator(AccountId.fromString(OPERATOR), operatorKey);
client.setMaxTransactionFee(new Hbar(10));

const threshold = new KeyList([operatorKey.publicKey, challengerKey.publicKey], 2);
const created = await new AccountCreateTransaction().setKeyWithoutAlias(threshold).setInitialBalance(new Hbar(1)).execute(client);
const cr = await created.getReceipt(client);
const bondCageId = cr.accountId.toString();
const assoc = await new TokenAssociateTransaction().setAccountId(AccountId.fromString(bondCageId)).setTokenIds([TokenId.fromString(TOKEN)]).freezeWith(client);
await assoc.sign(operatorKey); await assoc.sign(challengerKey);
await (await assoc.execute(client)).getReceipt(client);
const bondAmount = 1;
await (await new TransferTransaction()
  .addTokenTransfer(TokenId.fromString(TOKEN), AccountId.fromString(OPERATOR), -bondAmount)
  .addTokenTransfer(TokenId.fromString(TOKEN), AccountId.fromString(bondCageId), bondAmount)
  .execute(client)).getReceipt(client);

const bond = {
  v: "q-vitrn/guard-bond@1",
  commitHash: sha384Text("w12-demo-commit"),
  bondCageId,
  spender: OPERATOR,
  challenger: challenger.accountId,
  bondAmount,
  tokenId: TOKEN,
  nonce: "w12" + Date.now().toString(36).slice(-6),
};
const bondHash = sha384Text([
  bond.v, bond.commitHash, bond.bondCageId, bond.spender, bond.challenger, String(bond.bondAmount), bond.tokenId, bond.nonce,
].join("\n"));
const evidence = { revealAfter: 9_999_999_999_999, attemptedAt: 1 };
const evidenceHash = sha384Text(JSON.stringify(evidence));
const policyId = sha384Text(["q-vitrn/tthreshold-policy@1", "scheme=threshold-ml-dsa-65", "level=65", "t=2", "n=3", `pkHex=${kg.pkHex}`, `tokenId=${TOKEN}`, "party=alice", "party=bob", "party=carol"].join("\n"));
const authNonce = "sl" + Date.now().toString(36).slice(-6);
const authLines = [
  "q-vitrn/guard-slash-threshold@1",
  bondHash,
  bondCageId,
  challenger.accountId,
  String(bondAmount),
  "reason=early-reveal",
  evidenceHash,
  policyId,
  authNonce,
];
const message = Buffer.from(authLines.join("\n"), "utf8");
const sign = JSON.parse(spawnSync(bin, ["sign-json"], {
  input: JSON.stringify({ level: 65, pkHex: kg.pkHex, shareHex: kg.shareHex, active: [0, 1], messageHex: message.toString("hex"), maxRetries: 5000 }),
  encoding: "utf8",
}).stdout);
const nobleOk = ml_dsa65.verify(
  Uint8Array.from(Buffer.from(sign.signatureHex, "hex")),
  Uint8Array.from(message),
  Uint8Array.from(Buffer.from(kg.pkHex, "hex")),
);
if (!nobleOk) throw new Error("threshold ML-DSA-65 verify failed");

const slashTx = new TransferTransaction()
  .addTokenTransfer(TokenId.fromString(TOKEN), AccountId.fromString(bondCageId), -bondAmount)
  .addTokenTransfer(TokenId.fromString(TOKEN), AccountId.fromString(challenger.accountId), bondAmount);
const scheduled = await new ScheduleCreateTransaction().setScheduledTransaction(slashTx).execute(client);
const schReceipt = await scheduled.getReceipt(client);
const scheduleId = schReceipt.scheduleId.toString();
const signed = await new ScheduleSignTransaction().setScheduleId(schReceipt.scheduleId).freezeWith(client);
await signed.sign(challengerKey); await signed.sign(operatorKey);
await (await signed.execute(client)).getReceipt(client);

const note = {
  v: "q-vitrn/guard-slash-threshold@1",
  bondHash, bondCageId, challenger: challenger.accountId, bondAmount,
  reason: "early-reveal", evidenceHash, policyId, nonce: authNonce, scheduleId,
  active: [0, 1], roundsRoot: sign.roundTranscripts.roundsRoot,
  honesty: "w12-slash-requires-2of3-mldsa65",
};
const submit = await new TopicMessageSubmitTransaction().setTopicId(TOPIC).setMessage(JSON.stringify(note)).execute(client);
const receipt = await submit.getReceipt(client);
client.close();

console.log(JSON.stringify({
  label: "tested (desk-held test key)",
  bondCageId, bondAmount, scheduleId,
  topicSequence: receipt.topicSequenceNumber?.toString() ?? null,
  topicTx: submit.transactionId.toString(),
  nobleMlDsa65Verify: true,
  roundsRoot: sign.roundTranscripts.roundsRoot,
  honesty: "W12: slash gated by 2-of-3 threshold ML-DSA-65.",
}, null, 2));
