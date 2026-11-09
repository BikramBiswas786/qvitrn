/**
 * q-vitrn/seal@1 core (ML-DSA-65 only). Spec: docs/qvitrn/SEAL-SPEC.md.
 * tools/verify.mjs is generated from this file plus scripts/seal/verify-cli.mjs by build-verify.mjs.
 */
import { sha384 } from "@noble/hashes/sha2.js";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";

export const SEAL_DOMAIN = "q-vitrn/seal@1";
export const KEY_DOMAIN = "q-vitrn/seal-key@1";
export const ALG = "ML-DSA-65";
export const PUBLIC_KEY_BYTES = 1952;
export const SIGNATURE_BYTES = 3309;
export const MAIN_TOPIC = "0.0.11345042";
/** New seals. Created with a submit key and no admin key, so it cannot be updated or deleted. */
export const MATERIAL_TOPIC = "0.0.11384804";
/** Earlier seals. This topic has a 2-of-3 admin key; Hedera will not clear it. Still accepted. */
export const LEGACY_MATERIAL_TOPIC = "0.0.11381220";
export const MATERIAL_TOPICS = [MATERIAL_TOPIC, LEGACY_MATERIAL_TOPIC];
export const LEAF_BYTES = 48;
export const ENTRY_BYTES = 56; // u64be(length) || leaf
export const FRAME_HEADER_BYTES = 12;
export const FRAME_PAYLOAD_BYTES = 1012; // 1,024-byte HCS message minus the 12-byte header
export const ENTRIES_PER_FRAME = 18; // 18 x 56 = 1,008 bytes
export const MAX_LEAVES = 4096;
export const MAX_COMMITMENT_BYTES = 1024;
const MAGIC = [0x51, 0x53, 0x02]; // "QS", frame layout 2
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
export function u64be(n) {
  const out = new Uint8Array(8);
  let v = BigInt(n);
  for (let i = 7; i >= 0; i--) {
    out[i] = Number(v & 0xffn);
    v >>= 8n;
  }
  return out;
}
const readU64 = (b, o) => {
  let v = 0n;
  for (let i = 0; i < 8; i++) v = (v << 8n) | BigInt(b[o + i]);
  return v;
};

/** Leaf = SHA-384("q-vitrn/seal@1" || u64be(length) || every byte of the file). */
export function fileLeaf(bytes) {
  return sha384.create().update(utf8(SEAL_DOMAIN)).update(u64be(bytes.length)).update(bytes).digest();
}
/** Leaves that cover zero bytes. A verifier refuses both whatever length is declared. */
export const EMPTY_STRING_SHA384 = sha384(new Uint8Array(0));
export const EMPTY_FILE_LEAF = fileLeaf(new Uint8Array(0));

/** Entry = u64be(declared length) || leaf. The Merkle tree is built over entries. */
export const entry = (length, leaf) => concat(u64be(length), leaf);

// RFC 9162 section 2.1: leaf node SHA-384(0x00 || entry), inner node SHA-384(0x01 || left || right).
const leafNode = (e) => sha384(concat(new Uint8Array([0]), e));
const innerNode = (l, r) => sha384(concat(new Uint8Array([1]), l, r));
function mth(items, lo, hi) {
  const n = hi - lo;
  if (n === 1) return leafNode(items[lo]);
  let k = 1;
  while (k * 2 < n) k *= 2;
  return innerNode(mth(items, lo, lo + k), mth(items, lo + k, hi));
}
export function merkleRoot(entries) {
  if (!entries.length) throw new Error("a batch needs at least one leaf");
  return mth(entries, 0, entries.length);
}

/** The exact bytes the one ML-DSA-65 signature covers. */
export function signedMessage({ root, n, bytes }) {
  return utf8(`${SEAL_DOMAIN}\nalg=${ALG}\nleaves=${n}\nbytes=${bytes}\nroot=${typeof root === "string" ? root : toHex(root)}\n`);
}
export const keyId = (publicKey) => toHex(sha384(concat(utf8(`${KEY_DOMAIN}\n${ALG}\n`), publicKey)));

/** Frame: "QS" 0x02 | kind | tag(4) | index u16 | total u16 | payload (max 1,012 bytes). */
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
export function keyFrames(publicKey) {
  const parts = split(publicKey, FRAME_PAYLOAD_BYTES);
  return parts.map((p, i) => frame(KIND.key, fromHex(keyId(publicKey).slice(0, 8)), i, parts.length, p));
}
export function sigFrames(root, signature) {
  const parts = split(signature, FRAME_PAYLOAD_BYTES);
  return parts.map((p, i) => frame(KIND.sig, root.subarray(0, 4), i, parts.length, p));
}
export function leafFrames(root, entries) {
  const parts = split(concat(...entries), ENTRIES_PER_FRAME * ENTRY_BYTES);
  return parts.map((p, i) => frame(KIND.leaves, root.subarray(0, 4), i, parts.length, p));
}

/** Main-topic commitment, compact JSON, under 1,024 bytes. */
export function commitment(c) {
  const text = JSON.stringify({ v: SEAL_DOMAIN, alg: ALG, root: c.root, n: c.n, bytes: c.bytes, topic: c.topic, first: c.first, last: c.last, key: c.key, kfirst: c.kfirst, klast: c.klast, sig: c.sig });
  if (utf8(text).length >= MAX_COMMITMENT_BYTES) throw new Error("commitment too long");
  return text;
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

/** The only hosts verify.mjs will ever contact. Anything else throws before a connection is made. */
export const MIRROR_ALLOWLIST = ["testnet.mirrornode.hedera.com"];
export function assertMirrorHost(url) {
  const u = new URL(url);
  if (u.protocol !== "https:" || !MIRROR_ALLOWLIST.includes(u.hostname) || (u.port && u.port !== "443")) {
    throw new SealError("NON_MIRROR_HOST", `refused ${u.protocol}//${u.host}; allowed: ${MIRROR_ALLOWLIST.map((h) => "https://" + h).join(", ")}`);
  }
  return u;
}

export function mirrorClient(base, fetchImpl = globalThis.fetch) {
  const origin = assertMirrorHost(base).origin;
  const contacted = [];
  async function get(pathOrUrl) {
    const url = new URL(pathOrUrl, origin);
    assertMirrorHost(url.href);
    contacted.push(url.href);
    for (let attempt = 0; attempt < 4; attempt++) {
      let res;
      try {
        res = await fetchImpl(url.href, { headers: { accept: "application/json" }, redirect: "error" });
      } catch (err) {
        if (err instanceof SealError) throw err;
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

const b64 = (s) => (typeof atob === "function" ? Uint8Array.from(atob(s), (c) => c.charCodeAt(0)) : new Uint8Array(Buffer.from(s, "base64")));
const ts = (s) => {
  const [a, b = "0"] = String(s).split(".");
  return BigInt(a) * 1_000_000_000n + BigInt(b.padEnd(9, "0").slice(0, 9));
};

/** Every message first..last of `topic`, in order. Fails if the mirror lacks any of them. */
async function readRange(m, topic, first, last) {
  if (last - first > 400) fail("BAD_RANGE", `${last - first + 1} messages is more than a seal can span`);
  const rows = [];
  let next = `/api/v1/topics/${topic}/messages?sequencenumber=gte:${first}&sequencenumber=lte:${last}&limit=100&order=asc`;
  while (next) {
    const body = await m.get(next);
    if (!body) break;
    for (const r of body.messages ?? []) rows.push({ seq: r.sequence_number, ts: r.consensus_timestamp, bytes: b64(r.message ?? "") });
    next = body.links?.next ?? null;
    if (rows.length && rows[rows.length - 1].seq >= last) break;
  }
  const got = rows.filter((r) => r.seq >= first && r.seq <= last);
  if (got.length !== last - first + 1) fail("MIRROR_INCOMPLETE", `the mirror returned ${got.length} of ${last - first + 1} messages ${topic}#${first}..#${last}`);
  return got;
}

/** Reassemble one framed object: every chunk present once, in sequence order. */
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
  frames.forEach((f, i) => {
    if (f.index !== i) fail("CHUNK_ORDER", `${label} chunk ${f.index + 1} sits at position ${i + 1} (sequence ${f.seq})`);
  });
  return { bytes: concat(...frames.map((f) => f.payload)), seqs: frames.map((f) => f.seq), firstSeq: frames[0].seq, lastSeq: frames[frames.length - 1].seq, lastTs: frames[frames.length - 1].ts };
}

const HEX96 = /^[0-9a-f]{96}$/;
const SEQ = (x) => Number.isInteger(x) && x >= 1 && x < 1e12;

export function parseCommitment(text) {
  let c;
  try {
    c = JSON.parse(text);
  } catch {
    fail("NOT_A_SEAL", "the main-topic message is not JSON");
  }
  if (c?.v !== SEAL_DOMAIN) fail("NOT_A_SEAL", `the message is "${typeof c?.v === "string" ? c.v : "unknown"}", not "${SEAL_DOMAIN}"`);
  if (c.alg === undefined && c.profile !== undefined) fail("NOT_A_SEAL", "a draft seal written before this spec (old frame layout, no declared lengths)");
  if (c.alg !== ALG) fail("BAD_COMMITMENT", `alg is ${c.alg}; only ${ALG} is accepted`);
  if (!HEX96.test(c.root ?? "") || !HEX96.test(c.key ?? "") || !HEX96.test(c.sig ?? "")) fail("BAD_COMMITMENT", "root, key and sig must be SHA-384 hex");
  if (!Number.isInteger(c.n) || c.n < 1 || c.n > MAX_LEAVES) fail("BAD_COMMITMENT", "leaf count out of range");
  if (!Number.isSafeInteger(c.bytes) || c.bytes < 1) fail("BAD_COMMITMENT", "declared byte total must be a positive integer");
  if (!MATERIAL_TOPICS.includes(c.topic)) fail("BAD_COMMITMENT", `topic is ${c.topic}; accepted witness topics are ${MATERIAL_TOPICS.join(" and ")}`);
  for (const k of ["first", "last", "kfirst", "klast"]) if (!SEQ(c[k])) fail("BAD_COMMITMENT", `${k} is not a sequence number`);
  if (c.first > c.last || c.kfirst > c.klast) fail("BAD_COMMITMENT", "a range ends before it starts");
  return c;
}

/** Verify the seal at MAIN_TOPIC#seq from the mirror alone. Throws SealError on the first failed rule. */
export async function verifySeal({ mirror, seq, fetchImpl }) {
  const m = mirrorClient(mirror, fetchImpl);
  const steps = [];
  const main = await m.get(`/api/v1/topics/${MAIN_TOPIC}/messages/${seq}`);
  if (!main) fail("NO_MESSAGE", `${MAIN_TOPIC} has no message ${seq} on this mirror`);
  const raw = b64(main.message ?? "");
  if (raw.length >= MAX_COMMITMENT_BYTES) fail("BAD_COMMITMENT", `main-topic message is ${raw.length} bytes; the limit is under ${MAX_COMMITMENT_BYTES}`);
  if (main.chunk_info && main.chunk_info.total !== 1) fail("BAD_COMMITMENT", "the commitment must be one message, not chunked");
  const c = parseCommitment(new TextDecoder().decode(raw));
  steps.push(`R1 commitment ${MAIN_TOPIC}#${seq}: one ${raw.length}-byte message; ${c.n} leaves, ${c.bytes} declared bytes, witness ${c.topic}#${c.first}..#${c.last}, key ${c.key.slice(0, 16)}… at #${c.kfirst}..#${c.klast}`);

  // Key: announced in earlier sequences, before the seal's first witness message.
  if (c.klast >= c.first) fail("KEY_NOT_FIRST", `the key announcement ends at ${c.topic}#${c.klast}, not before the seal's first witness message #${c.first}`);
  const key = assemble(await readRange(m, c.topic, c.kfirst, c.klast), KIND.key, c.key.slice(0, 8), "public key");
  if (key.firstSeq !== c.kfirst || key.lastSeq !== c.klast) fail("BAD_RANGE", "the key range does not start and end on key chunks");
  if (key.bytes.length !== PUBLIC_KEY_BYTES) fail("KEY_LENGTH", `public key is ${key.bytes.length} bytes; ${ALG} needs ${PUBLIC_KEY_BYTES}`);
  if (keyId(key.bytes) !== c.key) fail("KEY_MISMATCH", "the announced key does not hash to the commitment's key id");
  steps.push(`R2 key announced first: ${c.topic}#${c.kfirst}..#${c.klast}, ${PUBLIC_KEY_BYTES} bytes, hashes to the key id`);

  // Witness: every message in first..last on the mirror; all chunks present, once, in order.
  const rows = await readRange(m, c.topic, c.first, c.last);
  const tag = c.root.slice(0, 8);
  for (const r of rows) {
    const f = parseFrame(r.bytes);
    if (f && f.kind === KIND.key && f.tag === c.key.slice(0, 8)) fail("KEY_NOT_FIRST", `the signer key appears inside the seal at ${c.topic}#${r.seq}`);
  }
  const first = parseFrame(rows[0].bytes);
  const last = parseFrame(rows[rows.length - 1].bytes);
  if (!first || first.tag !== tag || !last || last.tag !== tag) fail("BAD_RANGE", "the witness range does not start and end on this seal's chunks");
  const sig = assemble(rows, KIND.sig, tag, "signature");
  const lv = assemble(rows, KIND.leaves, tag, "leaf list");
  if (sig.bytes.length !== SIGNATURE_BYTES) fail("SIG_LENGTH", `signature is ${sig.bytes.length} bytes; ${ALG} needs ${SIGNATURE_BYTES}`);
  if (toHex(sha384(sig.bytes)) !== c.sig) fail("SIG_HASH_MISMATCH", "the reassembled signature does not hash to the commitment's sig");
  if (ts(main.consensus_timestamp) <= ts(lv.lastTs) || ts(main.consensus_timestamp) <= ts(sig.lastTs)) fail("WITNESS_AFTER_COMMIT", "the commitment reached consensus before its witness");
  const others = rows.length - sig.seqs.length - lv.seqs.length;
  steps.push(`R3 witness complete: all ${rows.length} messages #${c.first}..#${c.last} on the mirror; signature ${sig.seqs.length}/${sig.seqs.length} chunks (#${sig.seqs.join(", #")}), leaf list ${lv.seqs.length}/${lv.seqs.length} chunks (#${lv.seqs.join(", #")})${others ? `; ${others} unrelated message(s) interleaved` : ""}`);

  // Leaves: count, no empty coverage, declared lengths add up, root rebuilds.
  if (lv.bytes.length !== c.n * ENTRY_BYTES) fail("LEAF_COUNT", `leaf list holds ${lv.bytes.length / ENTRY_BYTES} entries; commitment says ${c.n}`);
  const entries = [];
  const leaves = [];
  let total = 0n;
  for (let i = 0; i < c.n; i++) {
    const e = lv.bytes.subarray(i * ENTRY_BYTES, (i + 1) * ENTRY_BYTES);
    const len = readU64(e, 0);
    const leaf = e.subarray(8);
    if (len === 0n) fail("EMPTY_COVERAGE", `leaf ${i} declares a length of 0 bytes`);
    if (eq(leaf, EMPTY_STRING_SHA384)) fail("EMPTY_COVERAGE", `leaf ${i} is SHA-384 of empty input (38b060a7…) but declares ${len} bytes`);
    if (eq(leaf, EMPTY_FILE_LEAF)) fail("EMPTY_COVERAGE", `leaf ${i} is the seal leaf of a zero-length file but declares ${len} bytes`);
    total += len;
    entries.push(e);
    leaves.push({ index: i, length: Number(len), leaf: toHex(leaf) });
  }
  if (total !== BigInt(c.bytes)) fail("LENGTH_TOTAL", `declared lengths add up to ${total}; commitment says ${c.bytes}`);
  if (toHex(merkleRoot(entries)) !== c.root) fail("ROOT_MISMATCH", "the leaf list on the mirror does not rebuild the committed Merkle root");
  steps.push(`R4 leaf list: ${c.n} leaves, none empty, declared lengths total ${c.bytes} bytes; RFC 9162 Merkle root rebuilt and matches`);

  let ok = false;
  try {
    ok = ml_dsa65.verify(sig.bytes, signedMessage(c), key.bytes);
  } catch {
    ok = false;
  }
  if (!ok) fail("BAD_SIGNATURE", `${ALG} signature does not verify over the root under the announced key`);
  steps.push(`R5 one ${ALG} signature verifies over the root (${SEAL_DOMAIN}, ${c.n} leaves, ${c.bytes} bytes)`);
  return { ok: true, seq, commitment: c, consensus: main.consensus_timestamp, steps, leaves, contacted: m.contacted };
}
