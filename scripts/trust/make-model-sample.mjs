#!/usr/bin/env node
/**
 * Make the published model sample: one category-5 signer, a New pair over a sample text, a Hybrid receipt
 * bound to classic seal #1156, and the signer's trust root announced on the witness topic.
 * The signing keys live only in this process and are dropped at exit. Writes public/tools/samples/model-sample.json.
 *   QV_PAYER_FILE / QV_PAYER_ID / QV_SUBMIT_FILE as in scripts/hedera/test-wallet.mjs
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { sha384 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { classicRef, createCat5Signer, makeCat5, makeHybrid } from "../../src/lib/models/models.mjs";
import { classicFromSequence } from "../../src/lib/models/mirror-check.mjs";
import { ANCHOR_TOPIC, anchorText, ledgerTrust } from "../../src/lib/trust/anchor.mjs";
import { feesOf, loadWriter, submitOne } from "../hedera/test-wallet.mjs";

const text = "Q-VITRN published model sample. Change one character and the pair fails.";
const digest = bytesToHex(sha384(new TextEncoder().encode(text)));
const signer = createCat5Signer();
const pair = makeCat5(signer, { digest });
const found = await classicFromSequence(1156);
if (!found.ok) throw new Error(`seal #1156: ${found.detail}`);
const made = makeHybrid(classicRef({ sequence: 1156, root: String(found.root), keyId: found.keyId }), signer);
if (!made.ok) throw new Error(made.detail);
const root = signer.trust.root;
const w = loadWriter();
const sent = await submitOne(w, ANCHOR_TOPIC, anchorText(root));
w.client.close();
let check = { ok: false, detail: "" };
for (let i = 0; i < 20 && !check.ok; i++) {
  await new Promise((r) => setTimeout(r, 2000));
  check = await ledgerTrust(root, { seq: sent.sequence });
}
if (!check.ok) throw new Error(`read back failed: ${check.detail}`);
const fees = await feesOf([sent.transactionId]);
mkdirSync("public/tools/samples", { recursive: true });
const sample = {
  type: "qv-model-sample@1",
  note: "Public sample. The signing keys were made in one process and dropped. The trust root's owner fingerprint is announced on the witness topic.",
  text,
  digest,
  anchor: { topic: ANCHOR_TOPIC, sequence: sent.sequence, transactionId: sent.transactionId },
  trustRoot: root,
  pair,
  hybrid: made.receipt,
};
writeFileSync("public/tools/samples/model-sample.json", JSON.stringify(sample, null, 2) + "\n");
console.log(`anchor ${ANCHOR_TOPIC}#${sent.sequence} tx ${sent.transactionId}; ${check.detail}`);
console.log(`fee charged: ${fees.total} tinybar = ${fees.hbar} HBAR, payer ${w.payer}`);
