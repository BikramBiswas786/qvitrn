#!/usr/bin/env node
/**
 * q-vitrn/seal@1 standalone verifier. GENERATED from src/lib/qvitrn/seal-core.mjs and
 * scripts/seal/verify-cli.mjs by scripts/seal/build-verify.mjs; do not edit by hand.
 * Spec: docs/qvitrn/SEAL-SPEC.md. Talks only to the mirror node you pass.
 */
import { sha384 } from "@noble/hashes/sha2.js";
import { ml_dsa65, ml_dsa87 } from "@noble/post-quantum/ml-dsa.js";
/**
 * q-vitrn/seal@1 core: full-file leaves, RFC 9162 Merkle tree, witness frames, and a verifier that
 * reads only from a Hedera mirror node. Runs unchanged in Node 18+ and in browsers.
 * Spec: docs/qvitrn/SEAL-SPEC.md. The standalone CLI tools/verify.mjs is generated from this file.
 */

export const SEAL_DOMAIN = "q-vitrn/seal@1";
export const KEY_DOMAIN = "q-vitrn/seal-key@1";
export const PROOF_SCHEMA = "q-vitrn/seal-proof@1";
export const PROFILES = {
  "ML-DSA-65": { publicKeyBytes: 1952, signatureBytes: 3309, nistCategory: 3, impl: ml_dsa65 },
  "ML-DSA-87": { publicKeyBytes: 2592, signatureBytes: 4627, nistCategory: 5, impl: ml_dsa87 },
};
export const DEFAULT_PROFILE = "ML-DSA-65";
export const LEAF_BYTES = 48;
export const FRAME_HEADER_BYTES = 12;
export const FRAME_PAYLOAD_BYTES = 1012; // 1,024-byte HCS message minus the 12-byte header
export const LEAVES_PER_FRAME = 21; // 21 x 48 = 1,008 bytes
export const MAX_LEAVES = 65_536;
export const MAX_COMMITMENT_BYTES = 600;
const MAGIC = [0x51, 0x53, 0x01]; // "QS", frame version 1
export const KIND = { key: 0x4b, sig: 0x53, leaves: 0x4c }; // 'K', 'S', 'L'

const enc = new TextEncoder();
export const utf8 = (s) => enc.encode(s);
export function toHex(b) {
  let s = "";
  for (const x of b) s += x.toString(16).padStart(2, "0");
  return s;
}
export function fromHex(h) {
  if (typeof h !== "string" || h.length % 2 || /[^0-9a-f]/i.test(h)) throw new Error("bad hex");
  const out = new Uint8Array(h.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(h.slice(2 * i, 2 * i + 2), 16);
  return out;
}
export function concat(...parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}
const eq = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
function u64be(n) {
  const out = new Uint8Array(8);
  let v = BigInt(n);
  for (let i = 7; i >= 0; i--) {
    out[i] = Number(v & 0xffn);
    v >>= 8n;
  }
  return out;
}

/** Leaf = SHA-384("q-vitrn/seal@1" || u64be(length) || every byte of the file). */
export function leafHasher(declaredLength) {
  const h = sha384.create();
  h.update(utf8(SEAL_DOMAIN));
  h.update(u64be(declaredLength));
  return h;
}
export function fileLeaf(bytes) {
  return leafHasher(bytes.length).update(bytes).digest();
}
/** The two "covers nothing" leaves a verifier refuses outright. */
export const EMPTY_STRING_SHA384 = sha384(new Uint8Array(0));
export const EMPTY_FILE_LEAF = fileLeaf(new Uint8Array(0));
export function emptyCoverage(leaf) {
  if (eq(leaf, EMPTY_STRING_SHA384)) return "the leaf is SHA-384 of the empty string (covers zero bytes)";
  if (eq(leaf, EMPTY_FILE_LEAF)) return "the leaf is the seal leaf of a zero-length range (covers zero bytes)";
  return null;
}

// RFC 9162 section 2.1: leaf hash 0x00 || leaf, node hash 0x01 || left || right, ordered, no sorting.
export const leafNode = (leaf) => sha384(concat(new Uint8Array([0]), leaf));
export const innerNode = (l, r) => sha384(concat(new Uint8Array([1]), l, r));
function splitPoint(n) {
  let k = 1;
  while (k * 2 < n) k *= 2;
  return k;
}
function mth(leaves, lo, hi) {
  const n = hi - lo;
  if (n === 1) return leafNode(leaves[lo]);
  const k = splitPoint(n);
  return innerNode(mth(leaves, lo, lo + k), mth(leaves, lo + k, hi));
}
export function merkleRoot(leaves) {
  if (!leaves.length) throw new Error("a batch needs at least one leaf");
  return mth(leaves, 0, leaves.length);
}
function path(m, leaves, lo, hi) {
  const n = hi - lo;
  if (n === 1) return [];
  const k = splitPoint(n);
  if (m < k) return [...path(m, leaves, lo, lo + k), mth(leaves, lo + k, hi)];
  return [...path(m - k, leaves, lo + k, hi), mth(leaves, lo, lo + k)];
}
export function inclusionPath(leaves, index) {
  if (index < 0 || index >= leaves.length) throw new Error("index out of range");
  return path(index, leaves, 0, leaves.length);
}
/** RFC 9162 section 2.1.3.2 inclusion check. */
export function verifyInclusion(leaf, index, size, proof, root) {
  if (index < 0 || index >= size) return false;
  let fn = index;
  let sn = size - 1;
  let r = leafNode(leaf);
  for (const p of proof) {
    if (sn === 0) return false;
    if (fn % 2 === 1 || fn === sn) {
      r = innerNode(p, r);
      if (fn % 2 === 0) {
        while (fn % 2 === 0 && fn !== 0) {
          fn >>= 1;
          sn >>= 1;
        }
      }
    } else {
      r = innerNode(r, p);
    }
    fn >>= 1;
    sn >>= 1;
  }
  return sn === 0 && eq(r, root);
}

/** The exact bytes the batch signature covers. */
export function signedMessage({ profile, payer, n, root }) {
  return utf8(`${SEAL_DOMAIN}\nprofile=${profile}\npayer=${payer}\nleaves=${n}\nroot=${typeof root === "string" ? root : toHex(root)}\n`);
}
export function keyId(profile, publicKey) {
  return toHex(sha384(concat(utf8(`${KEY_DOMAIN}\n${profile}\n`), publicKey)));
}

/** Frames: "QS" 0x01 | kind | tag(4) | index u16 | total u16 | payload (max 1,012 bytes). */
export function frame(kind, tag, index, total, payload) {
  if (payload.length > FRAME_PAYLOAD_BYTES) throw new Error("frame payload too long");
  const out = new Uint8Array(FRAME_HEADER_BYTES + payload.length);
  out.set(MAGIC, 0);
  out[3] = kind;
  out.set(tag.subarray(0, 4), 4);
  out[8] = index >> 8;
  out[9] = index & 0xff;
  out[10] = total >> 8;
  out[11] = total & 0xff;
  out.set(payload, FRAME_HEADER_BYTES);
  return out;
}
export function parseFrame(bytes) {
  if (bytes.length < FRAME_HEADER_BYTES || bytes[0] !== MAGIC[0] || bytes[1] !== MAGIC[1] || bytes[2] !== MAGIC[2]) return null;
  return { kind: bytes[3], tag: toHex(bytes.subarray(4, 8)), index: (bytes[8] << 8) | bytes[9], total: (bytes[10] << 8) | bytes[11], payload: bytes.subarray(FRAME_HEADER_BYTES) };
}
function split(bytes, size) {
  const out = [];
  for (let o = 0; o < bytes.length; o += size) out.push(bytes.subarray(o, o + size));
  return out;
}
export function keyFrames(profile, publicKey) {
  const tag = fromHex(keyId(profile, publicKey).slice(0, 8));
  const parts = split(publicKey, FRAME_PAYLOAD_BYTES);
  return parts.map((p, i) => frame(KIND.key, tag, i, parts.length, p));
}
export function sigFrames(root, signature) {
  const parts = split(signature, FRAME_PAYLOAD_BYTES);
  return parts.map((p, i) => frame(KIND.sig, root.subarray(0, 4), i, parts.length, p));
}
export function leafFrames(root, leaves) {
  const parts = split(concat(...leaves), LEAVES_PER_FRAME * LEAF_BYTES);
  return parts.map((p, i) => frame(KIND.leaves, root.subarray(0, 4), i, parts.length, p));
}

/** Main-topic commitment, compact JSON, under 600 bytes. */
export function commitment(c) {
  const o = { v: SEAL_DOMAIN, profile: c.profile, root: c.root, n: c.n, payer: c.payer, mat: c.mat, first: c.first, last: c.last, key: c.key, kfirst: c.kfirst, klast: c.klast, sig: c.sig };
  const text = JSON.stringify(o);
  if (utf8(text).length >= MAX_COMMITMENT_BYTES) throw new Error("commitment too long");
  return text;
}

export function proofFor({ topic, seq, leaves, index }) {
  return { v: PROOF_SCHEMA, topic, seq: Number(seq), index, n: leaves.length, leaf: toHex(leaves[index]), path: inclusionPath(leaves, index).map(toHex) };
}

// ---------------------------------------------------------------- verifier (mirror only)

export class SealError extends Error {
  constructor(code, detail) {
    super(`${code}: ${detail}`);
    this.code = code;
    this.detail = detail;
  }
}
const fail = (code, detail) => {
  throw new SealError(code, detail);
};

const ACCT = /^0\.0\.\d{1,10}$/;
const HEX96 = /^[0-9a-f]{96}$/;
const SEQ = (x) => Number.isInteger(x) && x >= 1 && x < 1e12;

/**
 * Mirror client. Every request is checked against the mirror origin before it is sent; any other
 * host throws. `contacted` lists every URL fetched, for the no-website run.
 */
export function mirrorClient(base, fetchImpl = globalThis.fetch) {
  const u = new URL(base);
  const origin = u.origin;
  const contacted = [];
  async function get(pathOrUrl) {
    const url = new URL(pathOrUrl.startsWith("http") ? pathOrUrl : origin + pathOrUrl);
    if (url.origin !== origin) throw new SealError("NON_MIRROR_HOST", `refused to contact ${url.origin}; only ${origin} is allowed`);
    contacted.push(url.href);
    for (let attempt = 0; attempt < 4; attempt++) {
      let res;
      try {
        res = await fetchImpl(url.href, { headers: { accept: "application/json" } });
      } catch (err) {
        if (attempt === 3) throw new SealError("MIRROR_UNREACHABLE", String(err?.message ?? err));
        await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
        continue;
      }
      if (res.status === 404) return null;
      if (res.status === 429 || res.status >= 500) {
        await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
        continue;
      }
      if (!res.ok) throw new SealError("MIRROR_HTTP", `${res.status} for ${url.pathname}`);
      return res.json();
    }
    throw new SealError("MIRROR_HTTP", `mirror kept failing for ${url.pathname}`);
  }
  return { origin, contacted, get };
}

const b64 = (s) => {
  if (typeof atob === "function") return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  return new Uint8Array(Buffer.from(s, "base64"));
};
const ts = (s) => {
  const [a, b = "0"] = String(s).split(".");
  return BigInt(a) * 1_000_000_000n + BigInt(b.padEnd(9, "0").slice(0, 9));
};

/** All messages of `topic` with sequence numbers first..last, in order. Fails if any is missing. */
export async function readRange(m, topic, first, last) {
  if (last - first > 5000) fail("RANGE_TOO_LARGE", `${last - first + 1} messages`);
  const rows = [];
  let next = `/api/v1/topics/${topic}/messages?sequencenumber=gte:${first}&sequencenumber=lte:${last}&limit=100&order=asc`;
  while (next) {
    const body = await m.get(next);
    if (!body) break;
    for (const r of body.messages ?? []) rows.push({ seq: r.sequence_number, ts: r.consensus_timestamp, bytes: b64(r.message ?? ""), payer: r.payer_account_id });
    next = body.links?.next ?? null;
    if (rows.length && rows[rows.length - 1].seq >= last) break;
  }
  const want = last - first + 1;
  const got = rows.filter((r) => r.seq >= first && r.seq <= last);
  if (got.length !== want) fail("MIRROR_INCOMPLETE", `the mirror returned ${got.length} of ${want} messages ${first}..${last} on ${topic}`);
  return got;
}

/** Reassemble one framed object. Chunks must be complete, unique and in sequence order. */
function assemble(rows, kind, tag, label) {
  const frames = [];
  for (const r of rows) {
    const f = parseFrame(r.bytes);
    if (f && f.kind === kind && f.tag === tag) frames.push({ ...f, seq: r.seq, ts: r.ts });
  }
  if (!frames.length) fail("MISSING_CHUNK", `no ${label} chunks with tag ${tag} in the range`);
  const total = frames[0].total;
  if (frames.some((f) => f.total !== total)) fail("CHUNK_TOTAL", `${label} chunks disagree on the chunk count`);
  const seen = new Set();
  for (const f of frames) {
    if (seen.has(f.index)) fail("DUPLICATE_CHUNK", `${label} chunk ${f.index + 1} appears twice`);
    seen.add(f.index);
  }
  for (let i = 0; i < total; i++) if (!seen.has(i)) fail("MISSING_CHUNK", `${label} chunk ${i + 1} of ${total} is not on the mirror in the stated range`);
  if (frames.length !== total) fail("CHUNK_TOTAL", `${label}: ${frames.length} chunks for a total of ${total}`);
  frames.forEach((f, i) => {
    if (f.index !== i) fail("CHUNK_ORDER", `${label} chunk ${f.index + 1} sits at position ${i + 1} (sequence ${f.seq}); chunks must be in sequence order`);
  });
  return { bytes: concat(...frames.map((f) => f.payload)), firstSeq: frames[0].seq, lastSeq: frames[frames.length - 1].seq, lastTs: frames[frames.length - 1].ts };
}

/** Read and check a key announcement (used by the batch API before it trusts kfirst..klast). */
export async function readKeyAnnouncement(m, mat, kfirst, klast, profile, id) {
  if (!SEQ(kfirst) || !SEQ(klast) || kfirst > klast || klast - kfirst > 8) fail("BAD_RANGE", "key range out of bounds");
  const rows = await readRange(m, mat, kfirst, klast);
  const key = assemble(rows, KIND.key, id.slice(0, 8), "public key");
  if (key.firstSeq !== kfirst || key.lastSeq !== klast) fail("BAD_RANGE", "the key range does not start and end on key chunks");
  if (key.bytes.length !== PROFILES[profile].publicKeyBytes || keyId(profile, key.bytes) !== id) fail("KEY_MISMATCH", "the announced key does not hash to this key id");
  return key;
}

/** Parse and range-check a commitment. */
export function parseCommitment(text) {
  let c;
  try {
    c = JSON.parse(text);
  } catch {
    fail("NOT_A_SEAL", "the main-topic message is not JSON");
  }
  if (c?.v !== SEAL_DOMAIN) {
    const legacy = typeof c?.v === "string" ? c.v : "unknown";
    throw Object.assign(new SealError("NOT_A_SEAL", `the message is "${legacy}", not "${SEAL_DOMAIN}"`), { legacy, note: c });
  }
  if (!PROFILES[c.profile]) fail("BAD_COMMITMENT", `unknown profile ${c.profile}`);
  if (!HEX96.test(c.root ?? "") || !HEX96.test(c.key ?? "") || !HEX96.test(c.sig ?? "")) fail("BAD_COMMITMENT", "root, key and sig must be SHA-384 hex");
  if (!Number.isInteger(c.n) || c.n < 1 || c.n > MAX_LEAVES) fail("BAD_COMMITMENT", "leaf count out of range");
  if (!ACCT.test(c.payer ?? "") || !ACCT.test(c.mat ?? "")) fail("BAD_COMMITMENT", "payer and mat must be Hedera ids");
  for (const k of ["first", "last", "kfirst", "klast"]) if (!SEQ(c[k])) fail("BAD_COMMITMENT", `${k} is not a sequence number`);
  if (c.first > c.last || c.kfirst > c.klast) fail("BAD_COMMITMENT", "a range ends before it starts");
  return c;
}

/**
 * Verify a seal from the mirror. `files`: [{ name, bytes }] to check for full coverage.
 * `proofs`: optional seal-proof@1 objects to check against the root. Returns a report; throws
 * SealError with a code on the first failed rule.
 */
export async function verifySeal({ mirror, topic, seq, files = [], proofs = [], fetchImpl, onStep = () => {} }) {
  const m = mirrorClient(mirror, fetchImpl);
  const steps = [];
  const step = (s) => {
    steps.push(s);
    onStep(s);
  };
  const main = await m.get(`/api/v1/topics/${topic}/messages/${seq}`);
  if (!main) fail("NO_MESSAGE", `topic ${topic} has no message ${seq} on this mirror`);
  const raw = b64(main.message ?? "");
  const c = parseCommitment(new TextDecoder().decode(raw));
  if (raw.length >= MAX_COMMITMENT_BYTES) fail("BAD_COMMITMENT", `commitment is ${raw.length} bytes; the limit is under ${MAX_COMMITMENT_BYTES}`);
  const prof = PROFILES[c.profile];
  step(`commitment ${topic}#${seq}: ${raw.length} bytes, profile ${c.profile}, ${c.n} leaves, witness ${c.mat} ${c.first}..${c.last}, key ${c.kfirst}..${c.klast}`);

  if (c.klast >= c.first) fail("KEY_NOT_FIRST", `the key announcement ends at ${c.mat}#${c.klast}, not before the seal's first witness message #${c.first}`);
  const keyRows = await readRange(m, c.mat, c.kfirst, c.klast);
  const key = assemble(keyRows, KIND.key, c.key.slice(0, 8), "public key");
  if (key.firstSeq !== c.kfirst || key.lastSeq !== c.klast) fail("BAD_RANGE", "the key range does not start and end on key chunks");
  if (key.bytes.length !== prof.publicKeyBytes) fail("KEY_LENGTH", `public key is ${key.bytes.length} bytes; ${c.profile} needs ${prof.publicKeyBytes}`);
  if (keyId(c.profile, key.bytes) !== c.key) fail("KEY_MISMATCH", "the announced key does not hash to the commitment's key id");
  step(`key announced first at ${c.mat}#${c.kfirst}..${c.klast} (${key.bytes.length} bytes, id ${c.key.slice(0, 16)}…)`);

  const rows = await readRange(m, c.mat, c.first, c.last);
  const tag = c.root.slice(0, 8);
  const sig = assemble(rows, KIND.sig, tag, "signature");
  const lv = assemble(rows, KIND.leaves, tag, "leaf list");
  const inside = parseFrame(rows[0].bytes);
  const lastF = parseFrame(rows[rows.length - 1].bytes);
  if (!inside || inside.tag !== tag || !lastF || lastF.tag !== tag) fail("BAD_RANGE", "the witness range does not start and end on this seal's chunks");
  for (const r of rows) {
    const f = parseFrame(r.bytes);
    if (f && f.kind === KIND.key && f.tag === c.key.slice(0, 8)) fail("KEY_NOT_FIRST", `the signer key also appears inside the seal at ${c.mat}#${r.seq}`);
  }
  if (sig.lastSeq > lv.firstSeq) fail("CHUNK_ORDER", "leaf-list chunks start before the signature is complete");
  if (sig.bytes.length !== prof.signatureBytes) fail("SIG_LENGTH", `signature is ${sig.bytes.length} bytes; ${c.profile} needs ${prof.signatureBytes}`);
  if (toHex(sha384(sig.bytes)) !== c.sig) fail("SIG_HASH_MISMATCH", "the reassembled signature does not hash to the commitment");
  step(`signature reassembled: ${sig.bytes.length} bytes in ${Math.ceil(sig.bytes.length / FRAME_PAYLOAD_BYTES)} chunks, SHA-384 matches`);

  if (lv.bytes.length !== c.n * LEAF_BYTES) fail("LEAF_COUNT", `leaf list holds ${lv.bytes.length / LEAF_BYTES} leaves; commitment says ${c.n}`);
  const leaves = [];
  for (let i = 0; i < c.n; i++) leaves.push(lv.bytes.subarray(i * LEAF_BYTES, (i + 1) * LEAF_BYTES));
  leaves.forEach((l, i) => {
    const why = emptyCoverage(l);
    if (why) fail("EMPTY_COVERAGE", `leaf ${i}: ${why}`);
  });
  const root = merkleRoot(leaves);
  if (toHex(root) !== c.root) fail("ROOT_MISMATCH", "the leaf list does not rebuild the committed root");
  step(`leaf list: ${c.n} leaves in ${Math.ceil(c.n / LEAVES_PER_FRAME)} chunks; Merkle root rebuilt and matches`);

  if (ts(main.consensus_timestamp) <= ts(lv.lastTs) || ts(main.consensus_timestamp) <= ts(sig.lastTs)) fail("WITNESS_AFTER_COMMIT", "the commitment reached consensus before its witness");

  const msg = signedMessage({ profile: c.profile, payer: c.payer, n: c.n, root: c.root });
  let okSig = false;
  try {
    okSig = prof.impl.verify(sig.bytes, msg, key.bytes);
  } catch {
    okSig = false;
  }
  if (!okSig) fail("BAD_SIGNATURE", `${c.profile} signature does not verify over root, domain, payer ${c.payer} and leaf count`);
  step(`${c.profile} signature verifies over "${SEAL_DOMAIN}", payer ${c.payer}, ${c.n} leaves, root`);

  const fileResults = [];
  for (const f of files) {
    if (!f.bytes.length) fail("EMPTY_FILE", `${f.name} is empty; a zero-byte file cannot be sealed`);
    const leaf = fileLeaf(f.bytes);
    const index = leaves.findIndex((l) => eq(l, leaf));
    if (index < 0) fail("FILE_NOT_IN_BATCH", `${f.name} (${f.bytes.length} bytes, leaf ${toHex(leaf).slice(0, 16)}…) is not in the batch.${diagnose(f.bytes, leaves)}`);
    const proof = inclusionPath(leaves, index);
    if (!verifyInclusion(leaf, index, c.n, proof, root)) fail("BAD_INCLUSION", `${f.name}: inclusion path does not reach the root`);
    fileResults.push({ name: f.name, bytes: f.bytes.length, index, leaf: toHex(leaf), path: proof.length });
    step(`${f.name}: every byte (${f.bytes.length}) hashed; leaf ${index} of ${c.n}; inclusion path of ${proof.length} nodes reaches the root`);
  }
  for (const p of proofs) {
    if (p?.v !== PROOF_SCHEMA || Number(p.seq) !== Number(seq) || p.n !== c.n) fail("BAD_PROOF", "proof file is for another seal");
    const leaf = fromHex(p.leaf);
    if (!eq(leaf, leaves[p.index] ?? new Uint8Array())) fail("BAD_PROOF", `proof leaf is not leaf ${p.index} on the mirror`);
    if (!verifyInclusion(leaf, p.index, c.n, p.path.map(fromHex), root)) fail("BAD_PROOF", `proof for leaf ${p.index} does not reach the root`);
    step(`proof file for leaf ${p.index}: path of ${p.path.length} nodes reaches the root`);
  }
  return { ok: true, commitment: c, consensus: main.consensus_timestamp, steps, files: fileResults, contacted: m.contacted, leaves: leaves.map(toHex) };
}

function diagnose(bytes, leaves) {
  const has = (l) => leaves.some((x) => eq(x, l));
  if (leaves.some((x) => eq(x, sha384(bytes)))) return " The batch holds plain SHA-384 of these bytes without the seal domain and length.";
  if (bytes.length <= 64 * 1024 * 1024) {
    for (let d = -64; d <= 64; d++) {
      if (!d || bytes.length + d < 0) continue;
      if (has(leafHasher(bytes.length + d).update(bytes).digest())) return ` The batch holds these bytes with a declared length of ${bytes.length + d}, not ${bytes.length}.`;
    }
    for (const k of [Math.floor(bytes.length / 2), bytes.length - 1]) {
      if (k > 0 && has(fileLeaf(bytes.subarray(0, k)))) return ` The batch covers only the first ${k} of ${bytes.length} bytes (partial range).`;
    }
  }
  return "";
}

/* eslint-disable no-undef -- fragment: concatenated after seal-core.mjs into tools/verify.mjs by build-verify.mjs */
// ---------------------------------------------------------------- CLI
const USAGE = `verify.mjs: check a q-vitrn/seal@1 batch seal using only a Hedera mirror node.

  node verify.mjs --seq <main-topic sequence> [--mirror URL] [--topic 0.0.x]
                  [--file path ...] [--proof file.proof.json ...] [--json]

  --mirror  mirror node base URL (default https://testnet.mirrornode.hedera.com)
  --topic   main topic id (default 0.0.11345042)
  --file    a file that must be fully covered by the seal (repeatable)
  --proof   a seal-proof@1 JSON to check against the root (repeatable)
  --json    print the report as JSON

Exit 0 only if every rule passes. Exit 1 on a failed rule (the code says which),
2 on bad usage or an unreachable mirror, 3 when the message predates seal@1.
Needs: npm i @noble/post-quantum@0.7.1 @noble/hashes@2.4.0 (Node 18+). It contacts
no host except the mirror you name; any other host is refused before connecting.`;

async function legacyReport(m, note) {
  const out = { schema: note?.v ?? "unknown", lattice: "not checked", gaps: [] };
  const mat = /^(0\.0\.\d+)\/(\d+)\/(\d+)\/(\d+\.\d+)$/.exec(String(note?.mat ?? ""));
  if (!mat) {
    out.gaps.push("no mirror witness (mat:) field");
  } else {
    const [, topic, first, total, validStart] = mat;
    const body = await m.get(`/api/v1/topics/${topic}/messages?sequencenumber=gte:${first}&limit=${Number(total) + 20}&order=asc`);
    const parts = [];
    for (const r of body?.messages ?? []) {
      const ci = r.chunk_info;
      if (ci?.initial_transaction_id?.transaction_valid_start === validStart && ci.total === Number(total)) parts[ci.number - 1] = b64(r.message);
    }
    if (parts.filter(Boolean).length !== Number(total)) out.lattice = "witness chunks not all on the mirror";
    else {
      const bytes = concat(...parts);
      const magic = utf8("q-vitrn/material@1\n");
      if (!eq(bytes.subarray(0, magic.length), magic)) out.lattice = "witness is not q-vitrn/material@1";
      else {
        const len = (bytes[magic.length] << 8) | bytes[magic.length + 1];
        const s = magic.length + 2;
        const msg = bytes.subarray(s, s + len);
        const pk = bytes.subarray(s + len, s + len + 1952);
        const sg = bytes.subarray(s + len + 1952);
        // anchor@1 commits to "q-vitrn/roster@1\n<sha384 pk>" and "q-vitrn/sigs@1\n<sha384 pk> <sha384 sig>".
        const pkOk = toHex(sha384(utf8(`q-vitrn/roster@1\n${toHex(sha384(pk))}`))) === note.pk;
        const sgOk = toHex(sha384(utf8(`q-vitrn/sigs@1\n${toHex(sha384(pk))} ${toHex(sha384(sg))}`))) === note.sig;
        let v = false;
        try {
          v = ml_dsa65.verify(sg, msg, pk);
        } catch {
          v = false;
        }
        out.lattice = v && pkOk && sgOk ? "ML-DSA-65 signature in the mirror witness verifies, and its pk/sig hashes match the note" : `witness check failed (verify=${v}, pk=${pkOk}, sig=${sgOk})`;
      }
    }
  }
  out.gaps.push(
    "signs a job/intent record, not SHA-384(domain || length || every file byte)",
    "no Merkle root or leaf list on the mirror (one record, no batch)",
    "public key travels inside the same witness; it was not announced in an earlier sequence",
    "commitment does not name profile, chunk range and key id in the seal@1 form",
  );
  return out;
}

async function main(argv) {
  const args = { mirror: "https://testnet.mirrornode.hedera.com", topic: "0.0.11345042", files: [], proofs: [], json: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const v = () => {
      if (i + 1 >= argv.length) throw new Error(`${a} needs a value`);
      return argv[++i];
    };
    if (a === "--mirror") args.mirror = v().replace(/\/+$/, "").replace(/\/api\/v1$/, "");
    else if (a === "--topic") args.topic = v();
    else if (a === "--seq") args.seq = v();
    else if (a === "--file") args.files.push(v());
    else if (a === "--proof") args.proofs.push(v());
    else if (a === "--json") args.json = true;
    else if (a === "-h" || a === "--help") {
      console.log(USAGE);
      return 0;
    } else throw new Error(`unknown argument ${a}`);
  }
  if (!/^[1-9]\d{0,11}$/.test(args.seq ?? "") || !/^0\.0\.\d+$/.test(args.topic)) {
    console.error(USAGE);
    return 2;
  }
  const { readFileSync } = await import("node:fs");
  const { basename } = await import("node:path");
  const files = args.files.map((p) => ({ name: basename(p), bytes: new Uint8Array(readFileSync(p)) }));
  const proofs = args.proofs.map((p) => JSON.parse(readFileSync(p, "utf8")));
  const print = (o) => console.log(args.json ? JSON.stringify(o, null, 2) : o.text);
  try {
    const r = await verifySeal({ mirror: args.mirror, topic: args.topic, seq: Number(args.seq), files, proofs });
    print({ ok: true, code: "PASS", seq: Number(args.seq), commitment: r.commitment, files: r.files, steps: r.steps, contacted: [...new Set(r.contacted.map((u) => new URL(u).origin))], text: ["PASS " + args.topic + "#" + args.seq, ...r.steps.map((s) => "  ok  " + s), "  hosts contacted: " + [...new Set(r.contacted.map((u) => new URL(u).origin))].join(", ")].join("\n") });
    return 0;
  } catch (err) {
    if (err instanceof SealError && err.code === "NOT_A_SEAL" && err.legacy) {
      const m = mirrorClient(args.mirror);
      const rep = await legacyReport(m, err.note).catch((e) => ({ schema: err.legacy, lattice: String(e.message ?? e), gaps: [] }));
      print({ ok: false, code: "LEGACY", detail: err.detail, legacy: rep, text: [`LEGACY ${args.topic}#${args.seq}: ${err.detail}`, `  lattice: ${rep.lattice}`, ...rep.gaps.map((g) => "  does not meet seal@1: " + g)].join("\n") });
      return 3;
    }
    if (err instanceof SealError) {
      const code = ["MIRROR_UNREACHABLE", "MIRROR_HTTP"].includes(err.code) ? 2 : 1;
      print({ ok: false, code: err.code, detail: err.detail, text: `FAIL ${err.code}: ${err.detail}` });
      return code;
    }
    print({ ok: false, code: "ERROR", detail: String(err?.message ?? err), text: `ERROR ${err?.message ?? err}` });
    return 2;
  }
}

const isMain = typeof process !== "undefined" && process.argv[1] && import.meta.url === (await import("node:url")).pathToFileURL(process.argv[1]).href;
if (isMain) main(process.argv.slice(2)).then((c) => process.exit(c));
