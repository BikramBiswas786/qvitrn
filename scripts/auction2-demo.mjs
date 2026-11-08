/**
 * I4 dual-path auction2 live demo. Desk-held test keys. qrng=false.
 * Does not touch protected IDs.
 */
import { createHash, randomBytes } from "node:crypto";
import { spawnSync as _sp } from "node:child_process";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { Client, AccountId, PrivateKey, Hbar, TopicMessageSubmitTransaction } from "@hiero-ledger/sdk";

const OPERATOR = "0.0.10015230";
const TOPIC = "0.0.11345042";
const opHex = (process.env.HEDERA_OPERATOR_KEY ?? "").replace(/^0x/, "").trim();
if (!/^[0-9a-fA-F]{64}$/.test(opHex)) { console.error("HEDERA_OPERATOR_KEY required"); process.exit(1); }

const sha384Text = (v) => createHash("sha384").update(v, "utf8").digest("hex");
const sha384Hex = (buf) => createHash("sha384").update(buf).digest("hex");
const toHex = (u8) => Buffer.from(u8).toString("hex");

const auctionId = "a2" + Date.now().toString(36).slice(-8);
const accountId = OPERATOR;
const reveal = {
  v: "q-vitrn/auction2-reveal@1",
  auctionId,
  accountId,
  price: 12,
  size: 1,
  salt: "s" + randomBytes(4).toString("hex"),
};
const revealCanon = [
  reveal.v, reveal.auctionId, reveal.accountId, String(reveal.price), String(reveal.size), reveal.salt,
].join("\n");
const commitment = sha384Text(revealCanon);

function fetchDrand() {
  for (const url of [
    "https://api.drand.sh/public/latest",
    "https://drand.cloudflare.com/public/latest",
  ]) {
    const r = _sp("curl", ["-sS", "-m", "12", url], { encoding: "utf8" });
    if (r.status === 0 && r.stdout) {
      const j = JSON.parse(r.stdout);
      if (j.round && (j.randomness || j.signature)) {
        if (!j.randomness && j.signature) {
          // cloudflare may omit randomness; derive display from signature hash
          j.randomness = createHash("sha256").update(Buffer.from(j.signature, "hex")).digest("hex");
        }
        return j;
      }
    }
  }
  throw new Error("drand unreachable");
}
const drand = fetchDrand();
const seedCanon = [
  "q-vitrn/auction2-draw@1",
  auctionId,
  `drandRound=${drand.round}`,
  `drand=${String(drand.randomness).toLowerCase()}`,
  "certified=none",
  "qrng=false",
].join("\n");

const { publicKey, secretKey } = ml_dsa65.keygen();
const sig = ml_dsa65.sign(Buffer.from(seedCanon, "utf8"), secretKey, { extraEntropy: false });
const pqSeed = sha384Hex(Buffer.from(sig));
const mixedSeed = sha384Text(["q-vitrn/auction2-mix@1", String(drand.randomness).toLowerCase(), pqSeed, "none"].join("\n"));
const winnerScore = sha384Text(`${mixedSeed}\n${revealCanon}`);

const client = Client.forTestnet();
client.setOperator(AccountId.fromString(OPERATOR), PrivateKey.fromStringECDSA(opHex));
client.setMaxTransactionFee(new Hbar(10));

const commitNote = { v: "q-vitrn/auction2-commit@1", auctionId, accountId, commitment, pkSha384: sha384Hex(Buffer.from(publicKey)) };
const cSubmit = await new TopicMessageSubmitTransaction().setTopicId(TOPIC).setMessage(JSON.stringify(commitNote)).execute(client);
const cRec = await cSubmit.getReceipt(client);

const drawNote = {
  v: "q-vitrn/auction2-draw@1",
  auctionId,
  drandRound: drand.round,
  drandRandomness: String(drand.randomness).toLowerCase(),
  certifiedSlot: null,
  qrng: false,
  pqSeed,
  mixedSeed,
  winnerAccountId: accountId,
  winnerPrice: reveal.price,
  winnerSize: reveal.size,
  winnerScore,
  honesty: "dual-path-drand-plus-mldsa65-sig-hash-not-formal-vrf",
};
const dSubmit = await new TopicMessageSubmitTransaction().setTopicId(TOPIC).setMessage(JSON.stringify(drawNote)).execute(client);
const dRec = await dSubmit.getReceipt(client);
client.close();

const out = {
  label: "tested (desk-held test key)",
  auctionId,
  commitment,
  drandRound: drand.round,
  qrng: false,
  pqSeed,
  mixedSeed,
  winnerScore,
  commitSequence: cRec.topicSequenceNumber?.toString() ?? null,
  commitTx: cSubmit.transactionId.toString(),
  drawSequence: dRec.topicSequenceNumber?.toString() ?? null,
  drawTx: dSubmit.transactionId.toString(),
  nobleOk: ml_dsa65.verify(sig, Buffer.from(seedCanon, "utf8"), publicKey),
  honesty: "I4 dual-path: drand + ML-DSA-65 sig-hash seed (NOT a formal VRF). qrng=false.",
};
console.log(JSON.stringify(out, null, 2));
