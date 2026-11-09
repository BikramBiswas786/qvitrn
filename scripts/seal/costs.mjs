/** Measured Hedera fees of the seal vectors (mirror charged_tx_fee) next to the published schedule. */
import { readFileSync, writeFileSync } from "node:fs";
const MIRROR = "https://testnet.mirrornode.hedera.com/api/v1";
const V = JSON.parse(readFileSync(new URL("../../docs/qvitrn/seal-vectors/vectors.json", import.meta.url), "utf8"));
const get = async (p) => (await fetch(MIRROR + p)).json();
const rate = await get("/network/exchangerate");
const usdPerHbar = rate.current_rate.cent_equivalent / rate.current_rate.hbar_equivalent / 100;
const fees = new Map();
for (const t of V.transactions) {
  const [acct, rest] = t.id.split("@");
  const [s, n] = rest.split(".");
  const body = await get(`/transactions/${acct}-${s}-${n}`);
  const tx = body.transactions?.[0];
  fees.set(t.id, { tinybar: tx?.charged_tx_fee ?? null, bytes: t.bytes, topic: t.topic });
}
const sum = (ids) => ids.reduce((a, id) => a + (fees.get(id)?.tinybar ?? 0), 0);
// Published schedule (docs.hedera.com/networks/fees, read 2026-11-09): ConsensusSubmitMessage $0.0008 base,
// ConsensusSubmitMessageWithoutCustomFeeBytes $0.00000068 per byte above the first 100 included bytes.
const sched = (bytes) => 0.0008 + Math.max(0, bytes - 100) * 0.00000068;
const perVector = {};

const txs = V.transactions;
for (const [id, v] of Object.entries(V.vectors)) {
  if (!v.messages) continue;
  // vectors were written in order; find this vector's messages by its main-topic tx and the material messages before it
  const end = txs.findIndex((t) => t.id === v.tx);
  const slice = txs.slice(end - v.messages + 1, end + 1);

  const tb = sum(slice.map((t) => t.id));
  perVector[id] = { messages: slice.length, bytes: slice.reduce((a, t) => a + t.bytes, 0), measuredTinybar: tb, measuredUsd: +(tb / 1e8 * usdPerHbar).toFixed(6), scheduleUsd: +slice.reduce((a, t) => a + sched(t.bytes), 0).toFixed(6) };
}
const keyIds = txs.slice(0, 5).map((t) => t.id);
const out = { at: new Date().toISOString(), usdPerHbar: +usdPerHbar.toFixed(6), exchangeRate: rate.current_rate, keyAnnouncement: { messages: 5, measuredTinybar: sum(keyIds), measuredUsd: +(sum(keyIds) / 1e8 * usdPerHbar).toFixed(6) }, perVector, perMessage: [...fees.values()].slice(0, 12) };
writeFileSync(new URL("../../docs/qvitrn/seal-vectors/costs.json", import.meta.url), JSON.stringify(out, null, 2) + "\n");
console.log(JSON.stringify({ usdPerHbar: out.usdPerHbar, key: out.keyAnnouncement, v01: perVector.v01, v10: perVector.v10, v12: perVector.v12, sample: out.perMessage.slice(0, 6) }, null, 1));
