import test from "node:test";
import assert from "node:assert/strict";
import { fileLeaf, MAIN_TOPIC, MATERIAL_TOPIC, toHex } from "../../../scripts/seal/seal-core.mjs";
import { buildSeal } from "../../../scripts/seal/seal-writer.mjs";
import { createCat5Signer } from "./models.mjs";
import { hybridSealReceipt, prepareSealHybrid, verifySealHybrid } from "./seal-hybrid.mjs";

const te = new TextEncoder();
/** @param {string} text */
const fileOf = (text) => ({ size: te.encode(text).length, leaf: toHex(fileLeaf(te.encode(text))) });

/** Lay a built seal out on a fake mirror: key frames, then witness frames, then the commitment. @param {ReturnType<typeof buildSeal>} built */
function fakeLedger(built) {
  /** @type {Record<string, { seq: number, ts: string, bytes: Uint8Array }[]>} */
  const topics = { [MATERIAL_TOPIC]: [], [MAIN_TOPIC]: [] };
  let t = 1794300000;
  const put = (/** @type {string} */ topic, /** @type {Uint8Array} */ bytes) => {
    const seq = topics[topic].length + 1;
    topics[topic].push({ seq, ts: `${t++}.000000001`, bytes });
    return seq;
  };
  const k = built.keyMessages.map((m) => put(MATERIAL_TOPIC, m));
  const w = built.witnessMessages.map((m) => put(MATERIAL_TOPIC, m));
  const seq = put(MAIN_TOPIC, te.encode(built.commit({ kfirst: k[0], klast: k[k.length - 1], first: w[0], last: w[w.length - 1] })));
  const row = (/** @type {{ seq: number, ts: string, bytes: Uint8Array }} */ r) => ({ sequence_number: r.seq, consensus_timestamp: r.ts, message: Buffer.from(r.bytes).toString("base64") });
  const fetchImpl = async (/** @type {string} */ href) => {
    const u = new URL(href);
    const one = /\/api\/v1\/topics\/([^/]+)\/messages\/(\d+)$/.exec(u.pathname);
    if (one) {
      const r = topics[one[1]]?.[Number(one[2]) - 1];
      return r ? new Response(JSON.stringify(row(r))) : new Response("{}", { status: 404 });
    }
    const many = /\/api\/v1\/topics\/([^/]+)\/messages$/.exec(u.pathname);
    const range = u.searchParams.getAll("sequencenumber");
    const gte = Number(range.find((x) => x.startsWith("gte:"))?.slice(4) ?? 1);
    const lte = Number(range.find((x) => x.startsWith("lte:"))?.slice(4) ?? 1e9);
    const rows = (many ? topics[many[1]] ?? [] : []).filter((r) => r.seq >= gte && r.seq <= lte).map(row);
    return new Response(JSON.stringify({ messages: rows, links: { next: null } }));
  };
  return { seq, fetchImpl };
}

function sealWithHybrid(/** @type {string[]} */ texts, /** @type {any} */ signer = createCat5Signer()) {
  const files = texts.map(fileOf);
  const prepared = prepareSealHybrid(files, signer);
  const built = buildSeal({ leaves: [...files, ...prepared.extra] });
  const ledger = fakeLedger(built);
  const receipt = hybridSealReceipt({ sequence: ledger.seq, root: built.root, keyId: built.keyId }, prepared);
  return { files, prepared, built, ledger, receipt };
}

test("qv-hybrid@2: the pair and its trust root are sealed in the batch; passes ledger-pinned at seal time", async () => {
  const { receipt, ledger } = sealWithHybrid(["contract v3", "annex A"]);
  const v = await verifySealHybrid(receipt, { fetchImpl: ledger.fetchImpl });
  assert.equal(v.ok, true, v.detail);
  assert.equal(v.assurance, "ledger-pinned at seal time");
  assert.equal(v.cat5.assurance, "ledger-pinned");
  assert.match(v.detail, /existed at seal time/);
});

test("qv-hybrid@2 fails if either half fails, or if the pair is swapped, edited, or moved", async () => {
  const a = sealWithHybrid(["contract v3", "annex A"]);
  // classic half fails: wrong root / missing seal
  assert.equal((await verifySealHybrid({ ...a.receipt, seal: { ...a.receipt.seal, root: "0".repeat(96) } }, { fetchImpl: a.ledger.fetchImpl })).ok, false);
  const gone = await verifySealHybrid({ ...a.receipt, seal: { ...a.receipt.seal, sequence: "99" } }, { fetchImpl: a.ledger.fetchImpl });
  assert.equal(gone.ok, false);
  assert.equal(gone.classic.ok, false);
  // category-5 half fails: a pair made after the seal (not in the batch)
  const late = prepareSealHybrid(a.files);
  const after = await verifySealHybrid({ ...a.receipt, pairFile: new TextDecoder().decode(late.pairBytes), trustFile: new TextDecoder().decode(late.trustBytes) }, { fetchImpl: a.ledger.fetchImpl });
  assert.equal(after.ok, false);
  assert.equal(after.classic.ok, true);
  assert.match(after.cat5.detail, /not in the sealed batch/);
  // one flipped character in the sealed pair file
  const edited = await verifySealHybrid({ ...a.receipt, pairFile: a.receipt.pairFile.replace(/"value":"(.)/, (_m, c) => `"value":"${c === "A" ? "B" : "A"}`) }, { fetchImpl: a.ledger.fetchImpl });
  assert.equal(edited.ok, false);
  // the receipt of batch A pointed at batch B (a different seal) fails
  const b = sealWithHybrid(["something else"]);
  assert.equal((await verifySealHybrid({ ...a.receipt, seal: b.receipt.seal }, { fetchImpl: b.ledger.fetchImpl })).ok, false);
  // a pair that signs other leaves than the batch's own files fails even when sealed
  const files = [fileOf("one"), fileOf("two")];
  const wrong = prepareSealHybrid([files[0]]);
  const built = buildSeal({ leaves: [...files, ...wrong.extra] });
  const ledger = fakeLedger(built);
  const r = hybridSealReceipt({ sequence: ledger.seq, root: built.root }, wrong);
  const v = await verifySealHybrid(r, { fetchImpl: ledger.fetchImpl });
  assert.equal(v.ok, false);
  assert.match(v.cat5.detail, /signs something else/);
});

test("qv-hybrid@2 stress: 10 batches of 1-20 files all pass", async () => {
  for (let i = 0; i < 10; i++) {
    const texts = Array.from({ length: 1 + ((i * 7) % 20) }, (_, j) => `batch ${i} file ${j}`);
    const s = sealWithHybrid(texts);
    assert.equal((await verifySealHybrid(s.receipt, { fetchImpl: s.ledger.fetchImpl })).ok, true);
  }
});
