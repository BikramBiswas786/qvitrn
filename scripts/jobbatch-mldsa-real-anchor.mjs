/**
 * Wait for /tmp/mldsa-real-prove.json from a non-DEV_MODE host selftest,
 * verify receipt, anchor on HCS superseding seq 95.
 */
import { readFileSync, writeFileSync, existsSync, watchFile } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { Client, AccountId, PrivateKey, Hbar, TopicMessageSubmitTransaction } from "@hiero-ledger/sdk";

const OPERATOR = "0.0.10015230";
const TOPIC = "0.0.11345042";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const bin = join(root, "scripts/bin/qvitrn-jobbatch-mldsa");
const provePath = process.env.QVITRN_PROVE_JSON || "/tmp/mldsa-real-prove.json";
const opHex = (process.env.HEDERA_OPERATOR_KEY ?? "").replace(/^0x/, "").trim();

function tryLoad() {
  if (!existsSync(provePath)) return null;
  const raw = readFileSync(provePath, "utf8").trim();
  if (!raw.startsWith("{")) return null;
  try { return JSON.parse(raw); } catch { return null; }
}

async function anchor(out) {
  if (!/^[0-9a-fA-F]{64}$/.test(opHex)) throw new Error("HEDERA_OPERATOR_KEY required");
  if (!existsSync(bin)) throw new Error("missing mldsa host bin");
  const verify = spawnSync(bin, ["verify", out.receiptPath], {
    encoding: "utf8",
    env: { ...process.env, RISC0_DEV_MODE: "0" },
  });
  if (verify.status !== 0) throw new Error(verify.stderr || verify.stdout || "verify failed");
  const verified = JSON.parse(verify.stdout);
  if (verified.ok !== true || verified.pqSound !== true) throw new Error("verify JSON not pqSound");

  const client = Client.forTestnet();
  client.setOperator(AccountId.fromString(OPERATOR), PrivateKey.fromStringECDSA(opHex));
  client.setMaxTransactionFee(new Hbar(10));
  const note = {
    v: "q-vitrn/jobbatch-mldsa@1",
    rootHex: out.rootHex,
    journalHex: String(out.journalHex).slice(0, 80),
    imageIdHex: out.imageIdHex,
    n: out.n,
    level: out.level,
    pqSound: true,
    scheme: out.scheme,
    mode: "stark-mldsa-verify",
    unlocksLadderRung: "value-65",
    w11: true,
    devMode: false,
    supersedesSequence: "95",
    honesty: "risc0-stark-mldsa44-batch-no-groth16-real-prove",
  };
  const submit = await new TopicMessageSubmitTransaction().setTopicId(TOPIC).setMessage(JSON.stringify(note)).execute(client);
  const receipt = await submit.getReceipt(client);
  client.close();

  const result = {
    label: "tested (desk-held test key)",
    mode: "stark-mldsa-verify",
    devMode: false,
    pqSound: true,
    n: out.n,
    level: out.level,
    rootHex: out.rootHex,
    imageIdHex: out.imageIdHex,
    receiptPath: out.receiptPath,
    verifyOk: true,
    topicSequence: receipt.topicSequenceNumber?.toString() ?? null,
    topicTx: submit.transactionId.toString(),
    supersedesSequence: "95",
    unlocksLadderRung: "value-65",
    honesty: note.honesty,
  };
  writeFileSync("/tmp/demo-mldsa-real.json", JSON.stringify(result, null, 2));
  const fixture = join(root, "native/jobbatch-stark/fixtures/mldsa-batch-prove.json");
  writeFileSync(fixture, JSON.stringify({
    scheme: out.scheme, pqSound: true, n: out.n, level: out.level,
    rootHex: out.rootHex, imageIdHex: out.imageIdHex, journalHex: out.journalHex,
    honesty: note.honesty, mode: "stark-mldsa-verify", devMode: false,
    topicSequence: result.topicSequence, supersedesSequence: "95",
  }, null, 2));
  // Mark seq 95 fixture companion
  writeFileSync(join(root, "native/jobbatch-stark/fixtures/mldsa-batch-seq95-dev.json"), JSON.stringify({
    topicSequence: "95",
    devMode: true,
    supersededBy: result.topicSequence,
    warning: "Sequence 95 is DEV_MODE only — not a secure STARK receipt.",
  }, null, 2));
  console.log(JSON.stringify(result, null, 2));
}

const existing = tryLoad();
if (existing && existing.rootHex && existing.receiptPath) {
  await anchor(existing);
  process.exit(0);
}

console.error("Waiting for real prove JSON at", provePath);
await new Promise((resolve, reject) => {
  const t0 = Date.now();
  const timer = setInterval(async () => {
    const out = tryLoad();
    if (out && out.rootHex && out.receiptPath) {
      clearInterval(timer);
      try {
        await anchor(out);
        resolve(null);
      } catch (e) {
        reject(e);
      }
    } else if (Date.now() - t0 > 3_600_000) {
      clearInterval(timer);
      reject(new Error("timeout waiting for real prove (60m)"));
    }
  }, 5000);
});
