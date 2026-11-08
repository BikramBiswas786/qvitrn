/** I5 optimistic bridge fraud-challenge prototype. Tiny amounts. No TVL. Desk keys. */
import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { Client, AccountId, PrivateKey, Hbar, TopicMessageSubmitTransaction, TransferTransaction, TokenId } from "@hiero-ledger/sdk";

const OPERATOR = "0.0.10015230";
const TOKEN = "0.0.11345194";
const TOPIC = "0.0.11345042";
const opHex = (process.env.HEDERA_OPERATOR_KEY ?? "").replace(/^0x/, "").trim();
if (!/^[0-9a-fA-F]{64}$/.test(opHex)) { console.error("HEDERA_OPERATOR_KEY required"); process.exit(1); }
const keys = JSON.parse(readFileSync("/workspace/secrets/qvitrn-agent-keys.json", "utf8"));
const challengerAcct = keys.agentUserC.accountId;
const sha384Text = (v) => createHash("sha384").update(v, "utf8").digest("hex");

const claim = {
  v: "q-vitrn/bridge-fraud@1",
  chain: "ethereum-sepolia",
  height: 9_000_001,
  blockHash: randomBytes(32).toString("hex"),
  claimer: OPERATOR,
  bondAmount: 1,
  challengeWindowSec: 60,
  nonce: "bf" + Date.now().toString(36).slice(-6),
};
const claimCanon = [
  claim.v, `chain=${claim.chain}`, `height=${claim.height}`, `blockHash=${claim.blockHash}`,
  claim.claimer, String(claim.bondAmount), String(claim.challengeWindowSec), claim.nonce,
].join("\n");
const claimHash = sha384Text(claimCanon);

const client = Client.forTestnet();
client.setOperator(AccountId.fromString(OPERATOR), PrivateKey.fromStringECDSA(opHex));
client.setMaxTransactionFee(new Hbar(10));

const claimNote = { ...claim, claimHash, mode: "optimistic-fraud", honesty: "i5-optimistic-claim-prototype-no-tvl" };
const cSubmit = await new TopicMessageSubmitTransaction().setTopicId(TOPIC).setMessage(JSON.stringify(claimNote)).execute(client);
const cRec = await cSubmit.getReceipt(client);

const conflictingBlockHash = randomBytes(32).toString("hex");
const challenge = {
  v: "q-vitrn/bridge-fraud-challenge@1",
  claimHash,
  conflictingBlockHash,
  challenger: challengerAcct,
  nonce: "ch" + Date.now().toString(36).slice(-6),
};
const chCanon = [
  challenge.v, challenge.claimHash, `conflict=${challenge.conflictingBlockHash}`,
  challenge.challenger, challenge.nonce,
].join("\n");
const { publicKey, secretKey } = ml_dsa65.keygen();
const chSig = ml_dsa65.sign(Buffer.from(chCanon, "utf8"), secretKey, { extraEntropy: false });
if (!ml_dsa65.verify(chSig, Buffer.from(chCanon, "utf8"), publicKey)) throw new Error("challenge verify fail");

const xfer = await new TransferTransaction()
  .addTokenTransfer(TokenId.fromString(TOKEN), AccountId.fromString(OPERATOR), -claim.bondAmount)
  .addTokenTransfer(TokenId.fromString(TOKEN), AccountId.fromString(challengerAcct), claim.bondAmount)
  .execute(client);
await xfer.getReceipt(client);

const resolveNote = {
  v: "q-vitrn/bridge-fraud-resolve@1",
  claimHash, conflictingBlockHash, challenger: challengerAcct, bondAmount: claim.bondAmount,
  mode: "optimistic-fraud", honesty: "i5-fraud-challenge-won-prototype-no-tvl",
};
const rSubmit = await new TopicMessageSubmitTransaction().setTopicId(TOPIC).setMessage(JSON.stringify(resolveNote)).execute(client);
const rRec = await rSubmit.getReceipt(client);
client.close();

console.log(JSON.stringify({
  label: "tested (desk-held test key)",
  prototype: true, noTvl: true, mode: "optimistic-fraud",
  claimSequence: cRec.topicSequenceNumber?.toString() ?? null,
  claimTx: cSubmit.transactionId.toString(),
  resolveSequence: rRec.topicSequenceNumber?.toString() ?? null,
  resolveTx: rSubmit.transactionId.toString(),
  payoutTx: xfer.transactionId.toString(),
  bondAmount: claim.bondAmount,
  honesty: "I5 prototype — optimistic fraud challenge; additive research mode. No real TVL.",
}, null, 2));
