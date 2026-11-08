/** STARK batch n>1. Uses QVITRN_REAL_PROVE=1 for secure, else DEV_MODE labeled. */
import { existsSync, writeFileSync, mkdirSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { Client, AccountId, PrivateKey, Hbar, TopicMessageSubmitTransaction } from "@hiero-ledger/sdk";
const OPERATOR = "0.0.10015230";
const TOPIC = "0.0.11345042";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const bin = join(root, "scripts/bin/qvitrn-jobbatch-mldsa");
const opHex = (process.env.HEDERA_OPERATOR_KEY ?? "").replace(/^0x/, "").trim();
const real = process.env.QVITRN_REAL_PROVE === "1";
const proveFile = "/tmp/mldsa-n2-prove.json";
let out;
if (real && existsSync(proveFile) && readFileSync(proveFile, "utf8").trim().startsWith("{")) {
  out = JSON.parse(readFileSync(proveFile, "utf8"));
} else {
  const env = { ...process.env, RISC0_DEV_MODE: real ? "0" : "1" };
  const proved = spawnSync(bin, ["selftest", "2"], { encoding: "utf8", env, maxBuffer: 80_000_000 });
  if (proved.status !== 0) { console.error(proved.stderr || proved.stdout); process.exit(1); }
  out = JSON.parse(proved.stdout);
}
const verify = spawnSync(bin, ["verify", out.receiptPath], { encoding: "utf8", env: { ...process.env, RISC0_DEV_MODE: real ? "0" : "1" } });
const verified = JSON.parse(verify.stdout);
const client = Client.forTestnet();
client.setOperator(AccountId.fromString(OPERATOR), PrivateKey.fromStringECDSA(opHex));
client.setMaxTransactionFee(new Hbar(10));
const note = {
  v: "q-vitrn/jobbatch-mldsa@1",
  rootHex: out.rootHex, journalHex: String(out.journalHex).slice(0, 80), imageIdHex: out.imageIdHex,
  n: out.n, level: out.level, pqSound: !!(verified.pqSound && (real || process.env.RISC0_DEV_MODE === "0")),
  scheme: out.scheme, mode: "stark-mldsa-verify", batchSize: out.n,
  unlocksLadderRung: "value-65", w11: true,
  devMode: !real,
  honesty: real ? "risc0-stark-mldsa44-batch-n2-no-groth16" : "risc0-dev-mode-n2-logic-check-not-secure-proof",
};
const submit = await new TopicMessageSubmitTransaction().setTopicId(TOPIC).setMessage(JSON.stringify(note)).execute(client);
const receipt = await submit.getReceipt(client);
client.close();
mkdirSync(join(root, "native/jobbatch-stark/fixtures"), { recursive: true });
writeFileSync(join(root, "native/jobbatch-stark/fixtures/mldsa-batch-n2.json"), JSON.stringify({ ...note, topicSequence: receipt.topicSequenceNumber?.toString() }, null, 2));
console.log(JSON.stringify({
  label: "tested (desk-held test key)",
  mode: "stark-mldsa-verify",
  n: out.n, rootHex: out.rootHex, verifyOk: verified.ok === true,
  topicSequence: receipt.topicSequenceNumber?.toString() ?? null,
  topicTx: submit.transactionId.toString(),
  realProve: real, devMode: !real,
  honesty: note.honesty,
}, null, 2));
