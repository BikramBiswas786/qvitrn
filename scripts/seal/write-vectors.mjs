/**
 * Write the q-vitrn/seal@1 test vectors live on Hedera testnet and record their sequences.
 * Needs HEDERA_OPERATOR_KEY in the environment (never in the repo). Signer seeds for the
 * vector keys live outside the repo (SEAL_VECTOR_KEYS, default /workspace/secrets/seal-vector-keys.json).
 *   node scripts/seal/write-vectors.mjs [--only v01,v02]
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import * as S from "../../src/lib/qvitrn/seal-core.mjs";
import { sha384 } from "@noble/hashes/sha2.js";

const MAIN = "0.0.11345042";
const MAT = "0.0.11381220";
const OPERATOR = process.env.HEDERA_OPERATOR_ID || "0.0.10015230";
const OUT = new URL("../../docs/qvitrn/seal-vectors/", import.meta.url);
const FILES = new URL("files/", OUT);
const KEYS = process.env.SEAL_VECTOR_KEYS || "/workspace/secrets/seal-vector-keys.json";
const only = (process.argv.find((a) => a.startsWith("--only=")) ?? "").slice(7).split(",").filter(Boolean);

// ---- deterministic files
function stream(label, n) {
  const out = new Uint8Array(n);
  let o = 0;
  for (let i = 0; o < n; i++) {
    const b = sha384(S.utf8(`q-vitrn/seal-vectors/${label}/${i}`));
    out.set(b.subarray(0, Math.min(48, n - o)), o);
    o += 48;
  }
  return out;
}
export function vectorFiles() {
  const files = [];
  for (let i = 1; i <= 22; i++) files.push({ name: `batch-${String(i).padStart(2, "0")}.txt`, bytes: S.utf8(`q-vitrn seal@1 test vector file ${i}\nEvery byte of this file is covered by its leaf.\n`) });
  files.push({ name: "batch-23.bin", bytes: stream("batch-23", 4096) });
  return files;
}
const big = () => ({ name: "big-3995383.bin", bytes: stream("big", 3_995_383) });
function writeFiles() {
  mkdirSync(FILES, { recursive: true });
  for (const f of vectorFiles()) writeFileSync(new URL(f.name, FILES), f.bytes);
  const edited = new Uint8Array(vectorFiles()[6].bytes);
  edited[10] ^= 0x01;
  writeFileSync(new URL("batch-07-one-byte-edit.txt", FILES), edited);
  for (const f of [{ name: "small-a.txt", bytes: S.utf8("small vector file A\n") }, { name: "small-b.txt", bytes: S.utf8("small vector file B\n") }, { name: "small-c.txt", bytes: S.utf8("small vector file C\n") }]) writeFileSync(new URL(f.name, FILES), f.bytes);
  for (let i = 1; i <= 5; i++) writeFileSync(new URL(`p87-${i}.txt`, FILES), S.utf8(`ML-DSA-87 profile vector file ${i}\n`));
}
const file = (name) => ({ name, bytes: new Uint8Array(readFileSync(new URL(name, FILES))) });

// ---- keys
function keys() {
  let k = existsSync(KEYS) ? JSON.parse(readFileSync(KEYS, "utf8")) : {};
  for (const name of ["k65", "k87", "late65"]) k[name] ??= randomBytes(32).toString("hex");
  writeFileSync(KEYS, JSON.stringify(k, null, 2), { mode: 0o600 });
  const mk = (seedHex, profile) => ({ profile, ...S.PROFILES[profile].impl.keygen(S.fromHex(seedHex)) });
  return { k65: mk(k.k65, "ML-DSA-65"), k87: mk(k.k87, "ML-DSA-87"), late65: mk(k.late65, "ML-DSA-65") };
}

// ---- Hedera writer (sequential: each message waits for its receipt, so sequence order = write order)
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
      const id = tx.transactionId.toString();
      txs.push({ topic, id, bytes: bytes.length });
      return { seq: Number(rc.topicSequenceNumber.toString()), tx: id };
    } catch (err) {
      if (attempt >= 3) throw err;
      await new Promise((r) => setTimeout(r, 1500));
    }
  }
}
async function announce(key) {
  const fr = S.keyFrames(key.profile, key.publicKey);
  const seqs = [];
  for (const f of fr) seqs.push((await submit(MAT, f)).seq);
  return { id: S.keyId(key.profile, key.publicKey), kfirst: seqs[0], klast: seqs[seqs.length - 1] };
}

/**
 * Seal leaves with `key`. `mutate` lets a bad vector change the witness: it receives the
 * ordered message list [{kind, bytes}] and returns the list actually written.
 */
async function seal({ key, ann, leaves, mutate, sigOverride, commitOverride = {} }) {
  const root = S.merkleRoot(leaves);
  const msg = S.signedMessage({ profile: key.profile, payer: OPERATOR, n: leaves.length, root });
  let sig = S.PROFILES[key.profile].impl.sign(msg, key.secretKey);
  if (sigOverride) sig = sigOverride(sig);
  let list = [...S.sigFrames(root, sig).map((b) => ({ kind: "S", bytes: b })), ...S.leafFrames(root, leaves).map((b) => ({ kind: "L", bytes: b }))];
  if (mutate) list = await mutate(list);
  const seqs = [];
  for (const m of list) seqs.push((await submit(MAT, m.bytes)).seq);
  const c = S.commitment({ profile: key.profile, root: S.toHex(root), n: leaves.length, payer: OPERATOR, mat: MAT, first: seqs[0], last: seqs[seqs.length - 1], key: ann.id, kfirst: ann.kfirst, klast: ann.klast, sig: S.toHex(sha384(sig)), ...commitOverride });
  const main = await submit(MAIN, S.utf8(typeof commitOverride === "function" ? commitOverride(c, seqs) : c));
  return { seq: main.seq, tx: main.tx, root: S.toHex(root), first: seqs[0], last: seqs[seqs.length - 1], commitmentBytes: S.utf8(c).length, messages: list.length + 1 };
}

writeFiles();
const K = keys();
const outFile = new URL("vectors.json", OUT);
const prev = existsSync(outFile) ? JSON.parse(readFileSync(outFile, "utf8")) : { vectors: {} };
const result = { ...prev, generatedAt: new Date().toISOString(), mainTopic: MAIN, materialTopic: MAT, payer: OPERATOR, vectors: { ...prev.vectors } };
const want = (id) => !only.length || only.includes(id);
const t0 = txs.length;

const ann = prev.keys && !only.includes("keys") ? prev.keys : null;
let A65 = ann?.k65, A87 = ann?.k87;
if (!A65 || !A87) {
  A65 = await announce(K.k65);
  A87 = await announce(K.k87);
  result.keys = { k65: A65, k87: A87 };
}

const small = ["small-a.txt", "small-b.txt", "small-c.txt"].map(file);
const smallLeaves = small.map((f) => S.fileLeaf(f.bytes));
const record = (id, v) => {
  result.vectors[id] = v;
  writeFileSync(outFile, JSON.stringify(result, null, 2) + "\n");
  console.log(id, JSON.stringify(v));
};

if (want("v01")) {
  const fs = vectorFiles();
  const r = await seal({ key: K.k65, ann: A65, leaves: fs.map((f) => S.fileLeaf(f.bytes)) });
  record("v01", { title: "Valid batch, ML-DSA-65, 23 files (2 leaf chunks)", expect: "PASS", files: fs.map((f) => f.name), ...r });
}
if (want("v02")) {
  record("v02", { title: "One-byte edit of batch-07.txt checked against v01", expect: "FILE_NOT_IN_BATCH", sealOf: "v01", seq: result.vectors.v01.seq, files: ["batch-07-one-byte-edit.txt"] });
}
if (want("v03")) {
  const r = await seal({ key: K.k65, ann: A65, leaves: smallLeaves, mutate: (l) => l.filter((m, i) => !(m.kind === "S" && i === 2)) });
  record("v03", { title: "Missing chunk: signature chunk 3 of 4 never written", expect: "MISSING_CHUNK", files: small.map((f) => f.name), ...r });
}
if (want("v04")) {
  let lateAnn;
  const r = await seal({
    key: K.late65,
    ann: { id: S.keyId("ML-DSA-65", K.late65.publicKey), kfirst: 0, klast: 0 },
    leaves: smallLeaves,
    mutate: (l) => {
      const kf = S.keyFrames("ML-DSA-65", K.late65.publicKey).map((b) => ({ kind: "K", bytes: b }));
      return [l[0], ...kf, ...l.slice(1)];
    },
    commitOverride: (c, seqs) => {
      const o = JSON.parse(c);
      o.kfirst = seqs[1];
      o.klast = seqs[2];
      lateAnn = [o.kfirst, o.klast];
      return JSON.stringify(o);
    },
  });
  record("v04", { title: "Key not announced first: the signer key first appears inside the seal", expect: "KEY_NOT_FIRST", files: small.map((f) => f.name), lateKeySeqs: lateAnn, ...r });
}
if (want("v05")) {
  const b = big();
  const r = await seal({ key: K.k65, ann: A65, leaves: [S.EMPTY_STRING_SHA384, smallLeaves[0]] });
  record("v05", { title: "Empty-string hash: a leaf equal to SHA-384(\"\") offered for a 3,995,383-byte file", expect: "EMPTY_COVERAGE", files: [b.name], generated: true, ...r });
}
if (want("v06")) {
  const r = await seal({ key: K.k65, ann: A65, leaves: [S.EMPTY_FILE_LEAF, smallLeaves[1]] });
  record("v06", { title: "Empty range: a leaf over zero bytes (declared length 0)", expect: "EMPTY_COVERAGE", files: ["small-b.txt"], ...r });
}
if (want("v07")) {
  const f = file("small-c.txt");
  const wrong = S.leafHasher(f.bytes.length - 1).update(f.bytes).digest();
  const r = await seal({ key: K.k65, ann: A65, leaves: [smallLeaves[0], wrong] });
  record("v07", { title: "Wrong length: small-c.txt hashed with a declared length one byte short", expect: "FILE_NOT_IN_BATCH", files: ["small-c.txt"], ...r });
}
if (want("v08")) {
  const f = file("batch-23.bin");
  const half = S.fileLeaf(f.bytes.subarray(0, 2048));
  const r = await seal({ key: K.k65, ann: A65, leaves: [half, smallLeaves[0]] });
  record("v08", { title: "Partial range: batch-23.bin sealed over its first 2,048 of 4,096 bytes", expect: "FILE_NOT_IN_BATCH", files: ["batch-23.bin"], ...r });
}
if (want("v09")) {
  const r = await seal({ key: K.k65, ann: A65, leaves: smallLeaves, mutate: (l) => [l[0], l[2], l[1], ...l.slice(3)] });
  record("v09", { title: "Reordered chunks: signature chunks written 1, 3, 2, 4", expect: "CHUNK_ORDER", files: small.map((f) => f.name), ...r });
}
if (want("v10")) {
  const fs = [1, 2, 3, 4, 5].map((i) => file(`p87-${i}.txt`));
  const r = await seal({ key: K.k87, ann: A87, leaves: fs.map((f) => S.fileLeaf(f.bytes)) });
  record("v10", { title: "Valid batch, ML-DSA-87 profile, 5 files (signature in 5 chunks)", expect: "PASS", files: fs.map((f) => f.name), ...r });
}
if (want("v11")) {
  const r = await seal({ key: K.k65, ann: A65, leaves: smallLeaves, sigOverride: (s) => { const x = new Uint8Array(s); x[100] ^= 0x01; return x; } });
  record("v11", { title: "Flipped byte in the signature (commitment hashes the flipped bytes)", expect: "BAD_SIGNATURE", files: small.map((f) => f.name), ...r });
}
if (want("v12")) {
  const leaves = [];
  for (let i = 0; i < 1000; i++) leaves.push(S.fileLeaf(S.utf8(`q-vitrn seal@1 thousand-file vector ${i}\n`)));
  const r = await seal({ key: K.k65, ann: A65, leaves });
  record("v12", { title: "Valid 1,000-file batch, ML-DSA-65 (cost measurement)", expect: "PASS", files: ["thousand-0000.txt", "thousand-0999.txt"], generated: true, ...r });
}
result.transactions = [...(prev.transactions ?? []).filter((t) => !txs.some((x) => x.id === t.id)), ...txs.slice(t0)];
writeFileSync(outFile, JSON.stringify(result, null, 2) + "\n");
client.close();
console.log(`wrote ${txs.length} messages`);
