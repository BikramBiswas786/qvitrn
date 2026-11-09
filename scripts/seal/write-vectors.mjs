/**
 * Write the five q-vitrn/seal@1 test seals live on Hedera testnet (a: valid, b: flipped byte,
 * c: missing chunk, d: key not announced first, e: empty-file hash for a real file).
 * Each bad seal is built so the fault is visible from the mirror with only its sequence.
 * Needs HEDERA_OPERATOR_KEY in the environment (never in the repo). Signer seeds stay outside
 * the repo in SEAL_VECTOR_KEYS (default /workspace/secrets/seal-vector-keys.json).
 *   node scripts/seal/write-vectors.mjs
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { sha384 } from "@noble/hashes/sha2.js";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import * as S from "./seal-core.mjs";

const OPERATOR = process.env.HEDERA_OPERATOR_ID || "0.0.10015230";
const OUT = new URL("../../docs/qvitrn/seal-vectors/", import.meta.url);
const FILES = new URL("files/", OUT);
const KEYS = process.env.SEAL_VECTOR_KEYS || "/workspace/secrets/seal-vector-keys.json";

// ---- files (committed under docs/qvitrn/seal-vectors/files so anyone can recompute the leaves)
function stream(label, n) {
  const out = new Uint8Array(n);
  for (let i = 0, o = 0; o < n; i++, o += 48) out.set(sha384(S.utf8(`q-vitrn/seal-vectors/${label}/${i}`)).subarray(0, Math.min(48, n - o)), o);
  return out;
}
mkdirSync(FILES, { recursive: true });
const files = [];
for (let i = 1; i <= 20; i++) files.push({ name: `a-${String(i).padStart(2, "0")}.txt`, bytes: S.utf8(`q-vitrn seal@1 test file ${i} of batch (a).\nEvery byte of this file is covered by its leaf.\n`) });
files.push({ name: "a-21.bin", bytes: stream("a-21", 4096) });
for (const f of files) writeFileSync(new URL(f.name, FILES), f.bytes);
const small = ["b", "c", "d", "e"].map((x) => {
  const f = { name: `${x}-1.txt`, bytes: S.utf8(`q-vitrn seal@1 test file for case (${x}).\n`) };
  writeFileSync(new URL(f.name, FILES), f.bytes);
  return f;
});
const ent = (f) => S.entry(f.bytes.length, S.fileLeaf(f.bytes));

// ---- keys
const seeds = existsSync(KEYS) ? JSON.parse(readFileSync(KEYS, "utf8")) : {};
for (const k of ["spec65", "spec65late"]) seeds[k] ??= randomBytes(32).toString("hex");
writeFileSync(KEYS, JSON.stringify(seeds, null, 2), { mode: 0o600 });
const K = ml_dsa65.keygen(S.fromHex(seeds.spec65));
const LATE = ml_dsa65.keygen(S.fromHex(seeds.spec65late));

// ---- Hedera writer: each message waits for its receipt, so sequence order = write order
const sdk = await import("@hiero-ledger/sdk");
const raw = (process.env.HEDERA_OPERATOR_KEY ?? "").replace(/^0x/, "").trim();
if (!raw) throw new Error("HEDERA_OPERATOR_KEY is not set");
const client = sdk.Client.forTestnet();
client.setOperator(sdk.AccountId.fromString(OPERATOR), sdk.PrivateKey.fromStringECDSA(raw.length > 64 ? raw.slice(-64) : raw));
client.setDefaultMaxTransactionFee(new sdk.Hbar(2));
const txs = [];
async function submit(topic, bytes) {
  for (let attempt = 0; ; attempt++) {
    try {
      const tx = await new sdk.TopicMessageSubmitTransaction().setTopicId(topic).setMessage(Buffer.from(bytes)).execute(client);
      const rc = await tx.getReceipt(client);
      if (rc.status.toString() !== "SUCCESS") throw new Error(rc.status.toString());
      const seq = Number(rc.topicSequenceNumber.toString());
      txs.push({ topic, seq, tx: tx.transactionId.toString(), bytes: bytes.length });
      return seq;
    } catch (err) {
      if (attempt >= 3) throw err;
      await new Promise((r) => setTimeout(r, 1500));
    }
  }
}

/** Build, optionally tamper, write and commit one seal. */
async function seal({ key, entries, mutate, commitFix }) {
  const root = S.merkleRoot(entries);
  const n = entries.length;
  const bytes = entries.reduce((t, e) => t + Number(new DataView(e.buffer, e.byteOffset, 8).getBigUint64(0)), 0);
  const sig = ml_dsa65.sign(S.signedMessage({ root, n, bytes }), key.secretKey);
  let list = [...S.sigFrames(root, sig).map((b) => ({ kind: "S", bytes: b })), ...S.leafFrames(root, entries).map((b) => ({ kind: "L", bytes: b }))];
  if (mutate) list = mutate(list);
  const seqs = [];
  for (const msg of list) seqs.push(await submit(S.MATERIAL_TOPIC, msg.bytes));
  let c = { root: S.toHex(root), n, bytes, topic: S.MATERIAL_TOPIC, first: seqs[0], last: seqs[seqs.length - 1], key: S.keyId(key.publicKey), kfirst: ann.kfirst, klast: ann.klast, sig: S.toHex(sha384(sig)) };
  if (commitFix) c = commitFix(c, seqs, list);
  const text = S.commitment(c);
  const seq = await submit(S.MAIN_TOPIC, S.utf8(text));
  return { seq, commitment: JSON.parse(text), commitmentBytes: S.utf8(text).length, witness: list.map((m, i) => ({ seq: seqs[i], kind: m.kind, bytes: m.bytes.length })) };
}

// Resume: a run that stopped part-way keeps its key announcement and finished seals.
const prevFile = new URL("vectors.json", OUT);
const prev = existsSync(prevFile) ? JSON.parse(readFileSync(prevFile, "utf8")) : null;
const resume = prev?.key?.id === S.keyId(K.publicKey);
const result = { generatedAt: new Date().toISOString(), mainTopic: S.MAIN_TOPIC, materialTopic: S.MATERIAL_TOPIC, payer: OPERATOR, vectors: resume ? prev.vectors : {} };
if (resume) txs.push(...prev.transactions);
let ann;
if (resume) ann = { kfirst: prev.key.kfirst, klast: prev.key.klast };
else {
  const keyMsgs = [];
  for (const f of S.keyFrames(K.publicKey)) keyMsgs.push(await submit(S.MATERIAL_TOPIC, f));
  ann = { kfirst: keyMsgs[0], klast: keyMsgs[keyMsgs.length - 1] };
}
result.key = { id: S.keyId(K.publicKey), ...ann };
console.log("key", JSON.stringify(result.key));
const done = (id) => Boolean(result.vectors[id]);
const record = async (id, make) => {
  if (done(id)) return console.log(id, result.vectors[id].seq, "(already written)");
  const v = await make();
  result.vectors[id] = v;
  writeFileSync(new URL("vectors.json", OUT), JSON.stringify({ ...result, transactions: txs }, null, 2) + "\n");
  console.log(id, v.seq, v.expect);
};

await record("a", async () => ({ title: "Real batch: 21 files (a-01.txt .. a-21.bin), ML-DSA-65, key announced first", expect: "PASS", files: files.map((f) => f.name), ...(await seal({ key: K, entries: files.map(ent) })) }));

const bEntries = [ent(small[0]), ent(files[0]), ent(files[1])];
await record("b", async () => ({
  title: "One flipped byte: byte 20 of leaf 1 in the leaf-list chunk flipped after signing; commitment keeps the signed root",
  expect: "ROOT_MISMATCH",
  files: [small[0].name, files[0].name, files[1].name],
  ...(await seal({
    key: K,
    entries: bEntries,
    mutate: (l) =>
      l.map((m) => {
        if (m.kind !== "L") return m;
        const x = new Uint8Array(m.bytes);
        x[S.FRAME_HEADER_BYTES + S.ENTRY_BYTES + 8 + 20] ^= 0x01;
        return { ...m, bytes: x };
      }),
  })),
}));

await record("c", async () => ({
  title: "Missing chunk: signature chunk 3 of 4 never written",
  expect: "MISSING_CHUNK",
  files: [small[1].name, files[2].name],
  ...(await seal({ key: K, entries: [ent(small[1]), ent(files[2])], mutate: (l) => l.filter((m, i) => !(m.kind === "S" && i === 2)) })),
}));

await record("d", async () => ({
  title: "Key not announced first: the signer key's chunks are written inside the seal, after signature chunk 1",
  expect: "KEY_NOT_FIRST",
  files: [small[2].name, files[3].name],
  ...(await seal({
    key: LATE,
    entries: [ent(small[2]), ent(files[3])],
    mutate: (l) => [l[0], ...S.keyFrames(LATE.publicKey).map((b) => ({ kind: "K", bytes: b })), ...l.slice(1)],
    commitFix: (c, seqs, list) => {
      const k = list.map((m, i) => (m.kind === "K" ? seqs[i] : null)).filter(Boolean);
      return { ...c, kfirst: k[0], klast: k[k.length - 1] };
    },
  })),
}));

const BIG = 3_995_383;
const big = stream("e-big", BIG);
await record("e", async () => ({
  title: `Empty-file hash for a real file: leaf 0 is SHA-384 of empty input (38b060a7...) with declared length ${BIG} (the real file's seal leaf is ${S.toHex(S.fileLeaf(big)).slice(0, 16)}...); signed validly`,
  expect: "EMPTY_COVERAGE",
  files: [`e-big.bin (${BIG} bytes, generated by stream("e-big"), not committed)`, small[3].name],
  ...(await seal({ key: K, entries: [S.entry(BIG, S.EMPTY_STRING_SHA384), ent(small[3])] })),
}));

writeFileSync(new URL("vectors.json", OUT), JSON.stringify({ ...result, transactions: txs }, null, 2) + "\n");
client.close();
console.log(`wrote ${txs.length} messages`);
