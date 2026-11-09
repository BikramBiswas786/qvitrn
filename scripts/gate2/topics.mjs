import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
const require = createRequire("/workspace/qvitrn/package.json");
const sdk = require("@hiero-ledger/sdk");
const raw = process.env.HEDERA_TESTNET_PRIVATE_KEY.replace(/^0x/, ""); const opKey = sdk.PrivateKey.fromStringECDSA(raw.length > 64 ? raw.slice(-64) : raw);
const owners = JSON.parse(readFileSync("/workspace/secrets/owner-test-wallets.json", "utf8")).wallets;
const ok = (id) => sdk.PrivateKey.fromStringECDSA(owners.find(w => w.id === id).privHex.replace(/^0x/, "").slice(-64));
const o1 = ok("0.0.11353312"), o2 = ok("0.0.11353344");
const backup = JSON.parse(readFileSync("/workspace/secrets/backup-desk.json", "utf8"));
const bk = sdk.PrivateKey.fromStringECDSA(backup.privateKey.replace(/^0x/, ""));
const client = sdk.Client.forTestnet().setOperator("0.0.10015230", opKey);
const submit = new sdk.KeyList([opKey.publicKey, bk.publicKey], 1);
const admin = new sdk.KeyList([opKey.publicKey, o1.publicKey, o2.publicKey], 2);
const out = { submitKey: "1 of [operator 0.0.10015230, backup desk 0.0.11383399]", adminKey: "2 of [operator, 0.0.11353312, 0.0.11353344]" };
const mode = process.argv[2];
if (mode === "create-side") {
  const tx = await new sdk.TopicCreateTransaction().setAdminKey(admin).setSubmitKey(submit)
    .setTopicMemo("Q-VITRN side topic v2: onboarding, spend receipts, refunds (submit: operator OR backup desk)").freezeWith(client);
  await tx.sign(o1); await tx.sign(o2);
  const r = await tx.execute(client); const rc = await r.getReceipt(client);
  out.side2 = { topic: rc.topicId.toString(), tx: r.transactionId.toString(), status: rc.status.toString() };
}
if (mode === "create-side-noadmin") {
  const tx = await new sdk.TopicCreateTransaction().setSubmitKey(submit)
    .setTopicMemo("Q-VITRN side v2: onboard, spend, refund receipts; no admin key").freezeWith(client);
  const r = await tx.execute(client); const rc = await r.getReceipt(client);
  out.adminKey = "none (immutable)";
  out.side = { topic: rc.topicId.toString(), tx: r.transactionId.toString(), status: rc.status.toString() };
}
if (mode === "update-material") {
  throw new Error("refused: 0.0.11381220 already has an admin key and Hedera will not clear it. New seals use 0.0.11384804, created with a submit key and no admin key.");
}
if (mode === "create-witness-noadmin") {
  const tx = await new sdk.TopicCreateTransaction().setSubmitKey(submit)
    .setTopicMemo("q-vitrn/witness@1 no admin key").freezeWith(client);
  const r = await tx.execute(client); const rc = await r.getReceipt(client);
  out.adminKey = "none (immutable)";
  out.witness = { topic: rc.topicId.toString(), tx: r.transactionId.toString(), status: rc.status.toString() };
}
console.log(JSON.stringify(out));
writeFileSync(`/workspace/gate2/topics-${mode}.json`, JSON.stringify(out, null, 2));
client.close();
