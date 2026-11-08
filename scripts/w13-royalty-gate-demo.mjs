/** W13 checkpoint-gated royalty prototype. Tiny amounts. No TVL. Desk keys. Additive mode. */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { Client, AccountId, PrivateKey, Hbar, TopicMessageSubmitTransaction, TransferTransaction, TokenId } from "@hiero-ledger/sdk";

const OPERATOR = "0.0.10015230";
const TOKEN = "0.0.11345194";
const TOPIC = "0.0.11345042";
const opHex = (process.env.HEDERA_OPERATOR_KEY ?? "").replace(/^0x/, "").trim();
if (!/^[0-9a-fA-F]{64}$/.test(opHex)) { console.error("HEDERA_OPERATOR_KEY required"); process.exit(1); }
const keys = JSON.parse(readFileSync("/workspace/secrets/qvitrn-agent-keys.json", "utf8"));
const beneficiary = keys.agentUserA.accountId;
const sha384Text = (v) => createHash("sha384").update(v, "utf8").digest("hex");

const { publicKey, secretKey } = ml_dsa65.keygen();
const checkpoint = {
  v: "q-vitrn/royalty-checkpoint@1",
  epoch: 1,
  epochRoot: createHash("sha256").update("epoch-1-demo").digest("hex"),
  priorSequence: null,
  nonce: "cp" + Date.now().toString(36).slice(-6),
};
const cpCanon = [
  checkpoint.v, `epoch=${checkpoint.epoch}`, `epochRoot=${checkpoint.epochRoot}`,
  `priorSequence=none`, checkpoint.nonce,
].join("\n");
const cpSig = ml_dsa65.sign(Buffer.from(cpCanon, "utf8"), secretKey, { extraEntropy: false });
if (!ml_dsa65.verify(cpSig, Buffer.from(cpCanon, "utf8"), publicKey)) throw new Error("cp verify fail");
const checkpointHash = sha384Text(cpCanon);

const client = Client.forTestnet();
client.setOperator(AccountId.fromString(OPERATOR), PrivateKey.fromStringECDSA(opHex));
client.setMaxTransactionFee(new Hbar(10));

const cpNote = { ...checkpoint, checkpointHash, honesty: "w13-checkpoint-prototype-no-tvl", mode: "checkpoint-gated" };
const cpSubmit = await new TopicMessageSubmitTransaction().setTopicId(TOPIC).setMessage(JSON.stringify(cpNote)).execute(client);
const cpRec = await cpSubmit.getReceipt(client);
const checkpointSequence = cpRec.topicSequenceNumber?.toString() ?? "";

const amount = 1;
const payNonce = "ry" + Date.now().toString(36).slice(-6);
const payCanon = [
  "q-vitrn/royalty-gate@1", checkpointHash, beneficiary, String(amount), TOKEN, payNonce,
].join("\n");
const paySig = ml_dsa65.sign(Buffer.from(payCanon, "utf8"), secretKey, { extraEntropy: false });
if (!ml_dsa65.verify(paySig, Buffer.from(payCanon, "utf8"), publicKey)) throw new Error("pay verify fail");

const xfer = await new TransferTransaction()
  .addTokenTransfer(TokenId.fromString(TOKEN), AccountId.fromString(OPERATOR), -amount)
  .addTokenTransfer(TokenId.fromString(TOKEN), AccountId.fromString(beneficiary), amount)
  .execute(client);
await xfer.getReceipt(client);

const payNote = {
  v: "q-vitrn/royalty-gate@1", checkpointHash, checkpointSequence, beneficiary, amount, nonce: payNonce,
  mode: "checkpoint-gated", honesty: "w13-royalty-gated-by-checkpoint-prototype-no-tvl",
};
const paySubmit = await new TopicMessageSubmitTransaction().setTopicId(TOPIC).setMessage(JSON.stringify(payNote)).execute(client);
const payRec = await paySubmit.getReceipt(client);
client.close();

console.log(JSON.stringify({
  label: "tested (desk-held test key)",
  prototype: true, noTvl: true, mode: "checkpoint-gated",
  checkpointSequence, checkpointTx: cpSubmit.transactionId.toString(),
  paySequence: payRec.topicSequenceNumber?.toString() ?? null,
  payTx: paySubmit.transactionId.toString(),
  transferTx: xfer.transactionId.toString(),
  amount, beneficiary,
  honesty: "W13 prototype — checkpoint-gated royalty; additive to plain/proof-gated modes.",
}, null, 2));
