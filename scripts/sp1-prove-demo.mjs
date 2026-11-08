/** Anchor SP1 compressed STARK summary (from /tmp/qvitrn-sp1-prove.json). Desk agent submit. */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { Client, AccountId, PrivateKey, Hbar, TopicMessageSubmitTransaction } from "@hiero-ledger/sdk";
const TOPIC = "0.0.11345042";
const provePath = process.env.QVITRN_SP1_PROVE || "/tmp/qvitrn-sp1-prove.json";
if (!existsSync(provePath)) {
  console.error("missing prove file", provePath);
  process.exit(1);
}
const proved = JSON.parse(readFileSync(provePath, "utf8"));
if (!proved.pqSound || (proved.proofKind !== "compressed" && proved.proofKind !== "core")) {
  console.error("refuse: need core/compressed STARK with pqSound");
  process.exit(1);
}
const keys = JSON.parse(readFileSync("/workspace/secrets/qvitrn-agent-keys.json", "utf8"));
const agent = keys.agentUserA;
const note = {
  v: "q-vitrn/prover-backend@1",
  mode: "sp1-stark",
  scheme: proved.scheme,
  proofKind: proved.proofKind,
  pqSound: true,
  toolchainPresent: true,
  n: proved.n,
  publicValuesHex: String(proved.publicValuesHex || "").slice(0, 96),
  proofDigestSha256: proved.proofDigestSha256,
  vkHashSha256: proved.vkHashSha256,
  honesty: proved.honesty || "sp1-compressed-stark-no-groth16",
  additiveTo: ["risc0-stark"],
  signerType: "desk-held-agentUserA",
  signerAccount: agent.accountId,
  label: "tested (desk SP1 compressed prove + agent submit)",
  supersedesSequence: "106",
};
const client = Client.forTestnet();
client.setOperator(AccountId.fromString(agent.accountId), PrivateKey.fromStringECDSA(agent.privateKeyHex.replace(/^0x/, "")));
client.setMaxTransactionFee(new Hbar(10));
const submit = await new TopicMessageSubmitTransaction().setTopicId(TOPIC).setMessage(JSON.stringify(note)).execute(client);
const receipt = await submit.getReceipt(client);
client.close();
const out = {
  label: "tested (desk-held agentUserA)",
  mode: "sp1-stark",
  pqSound: true,
  proofKind: proved.proofKind,
  proofDigestSha256: proved.proofDigestSha256,
  topicSequence: receipt.topicSequenceNumber?.toString() ?? null,
  topicTx: submit.transactionId.toString(),
  honesty: note.honesty,
  signerType: "desk-held-agentUserA",
  supersedesSequence: "106",
};
mkdirSync("native/jobbatch-stark/fixtures/demo-wave-2026-11-08", { recursive: true });
writeFileSync("native/jobbatch-stark/fixtures/demo-wave-2026-11-08/sp1-backend-demo.json", JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
