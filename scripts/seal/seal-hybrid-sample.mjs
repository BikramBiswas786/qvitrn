#!/usr/bin/env node
/**
 * Write one real q-vitrn/seal@1 batch with a category-5 pair signed at seal time (qv-hybrid@2), paid by a
 * testnet wallet (never the site's operator). Writes public/tools/samples/hybrid-seal-sample.json.
 *   QV_PAYER_FILE / QV_PAYER_ID / QV_SUBMIT_FILE as in scripts/hedera/test-wallet.mjs
 * The ML-DSA-65 seal key and the category-5 keys live only in this process.
 */
import { writeFileSync } from "node:fs";
import { fileLeaf, MAIN_TOPIC, MATERIAL_TOPIC, toHex } from "./seal-core.mjs";
import { buildSeal } from "./seal-writer.mjs";
import { hybridSealReceipt, prepareSealHybrid, verifySealHybrid } from "../../src/lib/models/seal-hybrid.mjs";
import { feesOf, loadWriter, submitOne } from "../hedera/test-wallet.mjs";

const text = "Q-VITRN hybrid seal sample. A category-5 pair signed this file's leaf before the ML-DSA-65 seal was written.";
const bytes = new TextEncoder().encode(text);
const files = [{ size: bytes.length, leaf: toHex(fileLeaf(bytes)) }];
const prepared = prepareSealHybrid(files);
const built = buildSeal({ leaves: [...files, ...prepared.extra] });
const w = loadWriter();
const tx = [];
const k = [];
for (const m of built.keyMessages) { const s = await submitOne(w, MATERIAL_TOPIC, m); k.push(s.sequence); tx.push(s.transactionId); }
const wit = [];
for (const m of built.witnessMessages) { const s = await submitOne(w, MATERIAL_TOPIC, m); wit.push(s.sequence); tx.push(s.transactionId); }
const c = await submitOne(w, MAIN_TOPIC, built.commit({ kfirst: k[0], klast: k[k.length - 1], first: wit[0], last: wit[wit.length - 1] }));
tx.push(c.transactionId);
w.client.close();
console.log(`sealed ${MAIN_TOPIC}#${c.sequence}: key ${MATERIAL_TOPIC}#${k.join(",")}, witness #${wit.join(",")}`);
const receipt = hybridSealReceipt({ sequence: c.sequence, root: built.root, keyId: built.keyId }, prepared);
let v = { ok: false, detail: "" };
for (let i = 0; i < 30 && !v.ok; i++) {
  await new Promise((r) => setTimeout(r, 3000));
  v = await verifySealHybrid(receipt);
}
console.log(`check: ${v.ok ? "PASS" : "FAIL"} ${v.detail}`);
const fees = await feesOf(tx);
console.log(`messages ${tx.length}; fee charged: ${fees.total} tinybar = ${fees.hbar} HBAR, payer ${w.payer}`);
writeFileSync("public/tools/samples/hybrid-seal-sample.json", JSON.stringify({ type: "qv-hybrid-seal-sample@1", note: "Public sample. Sealed by a testnet wallet with keys that lived in one process.", text, receipt }, null, 2) + "\n");
console.log(JSON.stringify({ sequence: c.sequence, transactions: tx, feeTinybar: fees.total }));
