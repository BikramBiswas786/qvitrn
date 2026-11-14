#!/usr/bin/env node
/**
 * Announce a trust root on the witness topic as one qv-trust-anchor@1 message.
 *   node scripts/trust/announce-anchor.mjs <trust-root.json>
 * Needs QV_PAYER_FILE, QV_PAYER_ID and QV_SUBMIT_FILE (see scripts/hedera/test-wallet.mjs). Testnet only.
 * Prints the sequence, the transaction id and the fee read back from the mirror. Never prints a key.
 */
import { readFileSync } from "node:fs";
import { ANCHOR_TOPIC, anchorText, ledgerTrust } from "../../src/lib/trust/anchor.mjs";
import { feesOf, loadWriter, submitOne } from "../hedera/test-wallet.mjs";

const file = process.argv[2];
if (!file) {
  console.error("usage: announce-anchor.mjs <trust-root.json>");
  process.exit(2);
}
const parsed = JSON.parse(readFileSync(file, "utf8"));
const root = parsed.root ?? parsed;
const text = anchorText(root);
const w = loadWriter();
const sent = await submitOne(w, ANCHOR_TOPIC, text);
w.client.close();
console.log(`announced ${ANCHOR_TOPIC}#${sent.sequence} tx ${sent.transactionId} (${text.length} bytes)`);
let check = { ok: false, detail: "not yet on the mirror" };
for (let i = 0; i < 20 && !check.ok; i++) {
  await new Promise((r) => setTimeout(r, 2000));
  check = await ledgerTrust(root, { seq: sent.sequence });
}
console.log(`read back: ${check.ok ? "ledger-pinned" : "FAIL"} ${check.detail}`);
const fees = await feesOf([sent.transactionId]);
console.log(`fee charged: ${fees.total} tinybar = ${fees.hbar} HBAR, payer ${w.payer}`);
console.log(JSON.stringify({ topic: ANCHOR_TOPIC, sequence: sent.sequence, transactionId: sent.transactionId, feeTinybar: fees.total }));
