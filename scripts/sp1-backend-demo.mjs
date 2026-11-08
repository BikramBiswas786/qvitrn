/** Additive prover backend mode: record SP1 intent when toolchain absent; never claim pqSound. */
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { Client, AccountId, PrivateKey, Hbar, TopicMessageSubmitTransaction } from "@hiero-ledger/sdk";
const OPERATOR = "0.0.10015230";
const TOPIC = "0.0.11345042";
const opHex = (process.env.HEDERA_OPERATOR_KEY ?? "").replace(/^0x/, "").trim();
const present = existsSync(`${process.env.HOME}/.sp1`) || existsSync("/usr/local/bin/cargo-prove");
const note = {
  v: "q-vitrn/prover-backend@1",
  mode: "sp1-stark",
  toolchainPresent: present,
  pqSound: false,
  honesty: present
    ? "sp1-toolchain-detected-but-guest-not-ported-yet"
    : "sp1-toolchain-absent-intent-only-no-pqSound",
  journalIntentRoot: createHash("sha384").update("sp1-mldsa-batch-intent").digest("hex"),
};
const client = Client.forTestnet();
client.setOperator(AccountId.fromString(OPERATOR), PrivateKey.fromStringECDSA(opHex));
client.setMaxTransactionFee(new Hbar(10));
const submit = await new TopicMessageSubmitTransaction().setTopicId(TOPIC).setMessage(JSON.stringify(note)).execute(client);
const receipt = await submit.getReceipt(client);
client.close();
console.log(JSON.stringify({
  label: "tested (desk-held test key)",
  mode: "sp1-stark",
  additiveTo: ["risc0-stark"],
  toolchainPresent: present,
  pqSound: false,
  topicSequence: receipt.topicSequenceNumber?.toString() ?? null,
  topicTx: submit.transactionId.toString(),
  honesty: note.honesty,
}, null, 2));
