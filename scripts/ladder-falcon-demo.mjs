/** Additive Falcon cover on /ladder (Round-3 Falcon-padded — NOT FIPS 206). Desk agent wallet. */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { Client, AccountId, PrivateKey, Hbar, TopicMessageSubmitTransaction } from "@hiero-ledger/sdk";
import { loadFalcon, FALCON_512, FALCON_1024, FALCON_HONESTY } from "@qvitrn/falcon-wasm";

const TOPIC = "0.0.11345042";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const keys = JSON.parse(readFileSync("/workspace/secrets/qvitrn-agent-keys.json", "utf8"));
const agent = keys.agentUserA;
const sha384 = (b) => createHash("sha384").update(b).digest("hex");
const falcon = await loadFalcon();
falcon.useSystemRng();

async function cover(level) {
  const sizes = level === 1024 ? FALCON_1024 : FALCON_512;
  const mode = level === 1024 ? "falcon-1024" : "falcon-512";
  const msg = Buffer.from(`q-vitrn/ladder-falcon-cover\n${mode}\n${Date.now()}`, "utf8");
  const kp = falcon.keygen(level);
  const sig = falcon.sign(kp.secretKey, msg, level);
  const ok = falcon.verify(kp.publicKey, msg, sig, level);
  if (!ok) throw new Error(`${mode} verify failed`);
  const falconRoot = sha384(Buffer.concat([kp.publicKey, sig]));
  const note = {
    v: "q-vitrn/ladder-falcon-cover@1",
    page: "ladder",
    authMode: mode,
    level,
    purpose: "ladder-falcon-demo",
    falconRoot,
    messageSha384: sha384(msg),
    pkBytes: sizes.publicKeyBytes,
    sigBytes: sizes.signatureBytes,
    honesty: "round3-falcon-padded-ladder-cover-not-fips206",
    signerType: "desk-held-agentUserA",
    signerAccount: agent.accountId,
    label: "tested (desk-held ephemeral falcon + agent submit)",
  };
  const client = Client.forTestnet();
  client.setOperator(
    AccountId.fromString(agent.accountId),
    PrivateKey.fromStringECDSA(agent.privateKeyHex.replace(/^0x/, "")),
  );
  client.setMaxTransactionFee(new Hbar(10));
  const submit = await new TopicMessageSubmitTransaction().setTopicId(TOPIC).setMessage(JSON.stringify(note)).execute(client);
  const receipt = await submit.getReceipt(client);
  client.close();
  return {
    mode,
    topicSequence: receipt.topicSequenceNumber?.toString() ?? null,
    topicTx: submit.transactionId.toString(),
    falconRoot,
    verifyOk: true,
  };
}

const out = {
  label: "tested (desk-held agentUserA)",
  covers: [await cover(512), await cover(1024)],
  honesty: FALCON_HONESTY,
};
mkdirSync(join(root, "native/jobbatch-stark/fixtures/demo-wave-2026-11-08"), { recursive: true });
writeFileSync(
  join(root, "native/jobbatch-stark/fixtures/demo-wave-2026-11-08/ladder-falcon-demo.json"),
  JSON.stringify(out, null, 2),
);
console.log(JSON.stringify(out, null, 2));
