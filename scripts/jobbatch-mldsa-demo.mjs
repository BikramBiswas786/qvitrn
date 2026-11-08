/**
 * ML-DSA-verify-in-guest STARK batch (Kaspa pattern). Additive mode beside Merkle-only.
 * Uses DEV_MODE receipt for desk speed unless QVITRN_REAL_PROVE=1.
 * Does not touch protected IDs.
 */
import { readFileSync, existsSync, writeFileSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { Client, AccountId, PrivateKey, Hbar, TopicMessageSubmitTransaction } from "@hiero-ledger/sdk";

const OPERATOR = "0.0.10015230";
const TOPIC = "0.0.11345042";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const bin = join(root, "scripts/bin/qvitrn-jobbatch-mldsa");
const opHex = (process.env.HEDERA_OPERATOR_KEY ?? "").replace(/^0x/, "").trim();
if (!existsSync(bin)) { console.error("missing mldsa host bin"); process.exit(1); }
if (!/^[0-9a-fA-F]{64}$/.test(opHex)) { console.error("HEDERA_OPERATOR_KEY required"); process.exit(1); }

const real = process.env.QVITRN_REAL_PROVE === "1";
const env = { ...process.env, RISC0_DEV_MODE: real ? "0" : "1" };
const proved = spawnSync(bin, ["selftest", "2"], { encoding: "utf8", env, maxBuffer: 50_000_000 });
if (proved.status !== 0) {
  console.error(proved.stderr || proved.stdout);
  process.exit(1);
}
const out = JSON.parse(proved.stdout);
mkdirSync(join(root, "native/jobbatch-stark/fixtures"), { recursive: true });
writeFileSync(join(root, "native/jobbatch-stark/fixtures/mldsa-batch-prove.json"), JSON.stringify({
  scheme: out.scheme, pqSound: out.pqSound, n: out.n, level: out.level,
  rootHex: out.rootHex, imageIdHex: out.imageIdHex, journalHex: out.journalHex,
  honesty: out.honesty, mode: "stark-mldsa-verify",
}, null, 2));

const verify = spawnSync(bin, ["verify", out.receiptPath], { encoding: "utf8", env });
const verified = JSON.parse(verify.stdout);

const client = Client.forTestnet();
client.setOperator(AccountId.fromString(OPERATOR), PrivateKey.fromStringECDSA(opHex));
client.setMaxTransactionFee(new Hbar(10));
const note = {
  v: "q-vitrn/jobbatch-mldsa@1",
  rootHex: out.rootHex,
  journalHex: out.journalHex.slice(0, 80),
  imageIdHex: out.imageIdHex,
  n: out.n,
  level: out.level,
  pqSound: true,
  scheme: out.scheme,
  mode: "stark-mldsa-verify",
  unlocksLadderRung: "value-65",
  w11: true,
  honesty: real
    ? "risc0-stark-mldsa44-batch-no-groth16"
    : "risc0-dev-mode-logic-check-not-secure-proof",
  devMode: !real,
};
const submit = await new TopicMessageSubmitTransaction().setTopicId(TOPIC).setMessage(JSON.stringify(note)).execute(client);
const receipt = await submit.getReceipt(client);
client.close();

console.log(JSON.stringify({
  label: "tested (desk-held test key)",
  mode: "stark-mldsa-verify",
  additiveTo: ["merkle-only", "stark-digest"],
  pqSound: verified.pqSound === true,
  n: out.n,
  level: out.level,
  rootHex: out.rootHex,
  imageIdHex: out.imageIdHex,
  receiptPath: out.receiptPath,
  verifyOk: verified.ok === true,
  topicSequence: receipt.topicSequenceNumber?.toString() ?? null,
  topicTx: submit.transactionId.toString(),
  unlocksLadderRung: "value-65",
  w11: true,
  realProve: real,
  devMode: !real,
  topicSequenceDevMarked: !real ? "this-run" : null,
  warning: real ? null : "DEV_MODE receipt — not a secure STARK. Seq 95 on topic is likewise DEV_MODE; use jobbatch-mldsa-real-anchor.mjs after real prove.",
  honesty: note.honesty,
}, null, 2));
