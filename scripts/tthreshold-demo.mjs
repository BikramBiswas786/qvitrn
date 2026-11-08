/**
 * Live Relayer-TSaaS demo. Label: tested (desk-held test key).
 * Does not touch 0.0.11353344, schedule 0.0.11358624, cage 0.0.11357853, or vault 0.0.11354662.
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { ml_dsa44 } from "@noble/post-quantum/ml-dsa.js";
import {
  AccountId,
  AccountCreateTransaction,
  Client,
  Hbar,
  PrivateKey,
  KeyList,
  TokenAssociateTransaction,
  TokenId,
  TransferTransaction,
  ScheduleCreateTransaction,
  ScheduleSignTransaction,
  TopicMessageSubmitTransaction,
} from "@hiero-ledger/sdk";

const OPERATOR = "0.0.10015230";
const TOKEN = "0.0.11345194";
const TOPIC = "0.0.11345042";
const SITE = process.env.QVITRN_SITE || "https://qvitrn.vercel.app";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const bin = join(root, "scripts/bin/qvitrn-threshold-mldsa");

if (!existsSync(bin)) {
  console.error("missing CLI; build native/threshold-mldsa-cli first");
  process.exit(1);
}

const opHex = (process.env.HEDERA_OPERATOR_KEY ?? "").replace(/^0x/, "").trim();
if (!/^[0-9a-fA-F]{64}$/.test(opHex)) {
  console.error("HEDERA_OPERATOR_KEY required");
  process.exit(1);
}

const keys = JSON.parse(readFileSync("/workspace/secrets/qvitrn-agent-keys.json", "utf8"));
const A = keys.agentUserA;
const operatorKey = PrivateKey.fromStringECDSA(opHex);
const userAKey = PrivateKey.fromStringECDSA(A.privateKeyHex);

function sha384Text(value) {
  return createHash("sha384").update(value, "utf8").digest("hex");
}

const out = { label: "tested (desk-held test key)", steps: {} };

const kg = JSON.parse(spawnSync(bin, ["keygen", "--t", "2", "--n", "3"], { encoding: "utf8" }).stdout);
const partyIds = ["alice", "bob", "carol"];
const policyLines = [
  "q-vitrn/tthreshold-policy@1",
  "scheme=threshold-ml-dsa-44",
  "t=2",
  "n=3",
  `pkHex=${kg.pkHex}`,
  `tokenId=${TOKEN}`,
  ...[...partyIds].sort().map((id) => `party=${id}`),
];
const policyId = sha384Text(policyLines.join("\n"));
out.steps.keygen = { policyId, pkBytes: kg.pkHex.length / 2, t: 2, n: 3, scheme: kg.scheme };

const client = Client.forTestnet();
client.setOperator(AccountId.fromString(OPERATOR), operatorKey);
client.setMaxTransactionFee(new Hbar(10));

const threshold = new KeyList([operatorKey.publicKey, userAKey.publicKey], 2);
const created = await new AccountCreateTransaction()
  .setKeyWithoutAlias(threshold)
  .setInitialBalance(new Hbar(1))
  .execute(client);
const cr = await created.getReceipt(client);
const cageId = cr.accountId.toString();
out.steps.create = { cageId, createTx: created.transactionId.toString() };

const assoc = await new TokenAssociateTransaction()
  .setAccountId(AccountId.fromString(cageId))
  .setTokenIds([TokenId.fromString(TOKEN)])
  .freezeWith(client);
await assoc.sign(operatorKey);
await assoc.sign(userAKey);
const assocExec = await assoc.execute(client);
await assocExec.getReceipt(client);

const fund = await new TransferTransaction()
  .addTokenTransfer(TokenId.fromString(TOKEN), AccountId.fromString(OPERATOR), -1)
  .addTokenTransfer(TokenId.fromString(TOKEN), AccountId.fromString(cageId), 1)
  .execute(client);
await fund.getReceipt(client);
out.steps.fund = { fundTx: fund.transactionId.toString() };

const nonce = "tth" + Date.now().toString(36).slice(-6);
const releaseLines = ["q-vitrn/tthreshold@1", policyId, cageId, A.accountId, "1", TOKEN, nonce];
const message = Buffer.from(releaseLines.join("\n"), "utf8");
const messageHex = message.toString("hex");
const sessionId = "sess" + Date.now().toString(36).slice(-8);

const sign = JSON.parse(
  spawnSync(bin, ["sign-json"], {
    input: JSON.stringify({
      pkHex: kg.pkHex,
      shareHex: kg.shareHex,
      active: [0, 1],
      messageHex,
      maxRetries: 64,
    }),
    encoding: "utf8",
  }).stdout,
);
const nobleOk = ml_dsa44.verify(
  Uint8Array.from(Buffer.from(sign.signatureHex, "hex")),
  Uint8Array.from(message),
  Uint8Array.from(Buffer.from(kg.pkHex, "hex")),
);
if (!nobleOk) throw new Error("noble ml_dsa44.verify failed");
out.steps.sign = {
  active: [0, 1],
  roundsRoot: sign.roundTranscripts.roundsRoot,
  nobleMlDsa44Verify: true,
  signatureBytes: sign.signatureHex.length / 2,
};

async function api(body) {
  const res = await fetch(`${SITE}/api/tthreshold`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = await res.json();
  if (!json.ok) throw new Error(JSON.stringify(json));
  return json;
}

// Prefer live API after deploy; also anchor rounds locally so demo works pre-deploy.
const roundSeqs = [];
for (const [round, key] of [
  [1, "round1Hash"],
  [2, "round2Hash"],
  [3, "round3Hash"],
]) {
  const note = {
    v: "q-vitrn/tthreshold-round@1",
    policyId,
    sessionId,
    round,
    roundHash: sign.roundTranscripts[key],
    honesty: "relayer-round-digest-only",
  };
  const submit = await new TopicMessageSubmitTransaction().setTopicId(TOPIC).setMessage(JSON.stringify(note)).execute(client);
  const receipt = await submit.getReceipt(client);
  roundSeqs.push({
    round,
    topicSequence: receipt.topicSequenceNumber?.toString() ?? null,
    topicTx: submit.transactionId.toString(),
  });
}
out.steps.rounds = roundSeqs;

const anchor = {
  v: "q-vitrn/tthreshold-anchor@1",
  policyId,
  cageId,
  beneficiary: A.accountId,
  amount: 1,
  nonce,
  releaseHash: sha384Text(releaseLines.join("\n")),
  roundsRoot: sign.roundTranscripts.roundsRoot,
  round1Hash: sign.roundTranscripts.round1Hash,
  round2Hash: sign.roundTranscripts.round2Hash,
  round3Hash: sign.roundTranscripts.round3Hash,
  active: [0, 1],
  t: 2,
  n: 3,
  scheme: "threshold-ml-dsa-44",
  sessionId,
  honesty: "threshold-ml-dsa-44-mithril",
};
let anchorMsg = JSON.stringify(anchor);
if (Buffer.byteLength(anchorMsg) > 1024) {
  delete anchor.round1Hash;
  delete anchor.round2Hash;
  delete anchor.round3Hash;
  anchorMsg = JSON.stringify(anchor);
}
const anchorSubmit = await new TopicMessageSubmitTransaction().setTopicId(TOPIC).setMessage(anchorMsg).execute(client);
const anchorReceipt = await anchorSubmit.getReceipt(client);
out.steps.anchor = {
  topicSequence: anchorReceipt.topicSequenceNumber?.toString() ?? null,
  topicTx: anchorSubmit.transactionId.toString(),
};

const releaseTx = new TransferTransaction()
  .addTokenTransfer(TokenId.fromString(TOKEN), AccountId.fromString(cageId), -1)
  .addTokenTransfer(TokenId.fromString(TOKEN), AccountId.fromString(A.accountId), 1);
const scheduled = await new ScheduleCreateTransaction().setScheduledTransaction(releaseTx).execute(client);
const sr = await scheduled.getReceipt(client);
const scheduleId = sr.scheduleId.toString();
out.steps.schedule = { scheduleId, scheduleTx: scheduled.transactionId.toString() };

const signed = await new ScheduleSignTransaction().setScheduleId(scheduleId).freezeWith(client);
await signed.sign(userAKey);
const signExec = await signed.execute(client);
const signReceipt = await signExec.getReceipt(client);
out.steps.scheduleSign = {
  status: signReceipt.status.toString(),
  tx: signExec.transactionId.toString(),
  signer: A.accountId,
  label: "desk-held test key",
};

mkdirSync("/tmp/qvitrn-demos", { recursive: true });
writeFileSync("/tmp/qvitrn-demos/tthreshold-demo.json", JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));

// Best-effort hit live API (may 404 until deploy)
try {
  const reg = await api({ op: "register", t: 2, n: 3, pkHex: kg.pkHex, partyIds });
  out.steps.apiRegister = { policyId: reg.policyId };
  const rel = await api({
    op: "release",
    policy: { t: 2, n: 3, pkHex: kg.pkHex, partyIds, tokenId: TOKEN },
    cageId,
    beneficiary: A.accountId,
    amount: 1,
    nonce: nonce + "api",
    signatureHex: sign.signatureHex,
    active: [0, 1],
    rounds: sign.roundTranscripts,
    schedule: false,
  });
  out.steps.apiReleaseVerify = { ok: rel.ok, honesty: rel.honesty?.slice?.(0, 80) };
  writeFileSync("/tmp/qvitrn-demos/tthreshold-demo.json", JSON.stringify(out, null, 2));
  console.log(JSON.stringify({ api: out.steps.apiRegister, apiReleaseVerify: out.steps.apiReleaseVerify }));
} catch (err) {
  console.log(JSON.stringify({ apiPendingDeploy: String(err.message || err).slice(0, 200) }));
} finally {
  client.close();
}
