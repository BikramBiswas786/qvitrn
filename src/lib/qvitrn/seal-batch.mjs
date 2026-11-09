/**
 * Helpers for /seal, /verify and /api/seal on top of the q-vitrn/seal@1 core
 * (scripts/seal/seal-core.mjs, the same code tools/verify.mjs is generated from).
 * Kept out of the core so tools/verify.mjs stays exactly the verifier that was tested.
 */
import { sha384 } from "@noble/hashes/sha2.js";
import * as S from "../../../scripts/seal/seal-core.mjs";

export * from "../../../scripts/seal/seal-core.mjs";
export const PROOF_SCHEMA = "q-vitrn/seal-proof@1";

/** Streaming leaf: SHA-384("q-vitrn/seal@1" || u64be(length) || bytes...). Call .update() with every byte. */
export function leafHasher(length) {
  return sha384.create().update(S.utf8(S.SEAL_DOMAIN)).update(S.u64be(length));
}

const eq = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
/** Why an entry covers nothing (null when it covers bytes). Same rules as the verifier (L1, L2). */
export function emptyCoverage(length, leaf) {
  if (!(length > 0)) return "declares a length of 0 bytes";
  if (eq(leaf, S.EMPTY_STRING_SHA384)) return "is SHA-384 of empty input (38b060a7…), which covers no bytes";
  if (eq(leaf, S.EMPTY_FILE_LEAF)) return "is the seal leaf of a zero-length file";
  return null;
}

// RFC 9162 tree over entries (u64be(length) || leaf), as in the core.
const leafNode = (e) => sha384(S.concat(new Uint8Array([0]), e));
const innerNode = (l, r) => sha384(S.concat(new Uint8Array([1]), l, r));
const split = (n) => {
  let k = 1;
  while (k * 2 < n) k *= 2;
  return k;
};
function mth(items, lo, hi) {
  if (hi - lo === 1) return leafNode(items[lo]);
  const k = split(hi - lo);
  return innerNode(mth(items, lo, lo + k), mth(items, lo + k, hi));
}
function path(m, items, lo, hi) {
  if (hi - lo === 1) return [];
  const k = split(hi - lo);
  if (m < k) return [...path(m, items, lo, lo + k), mth(items, lo + k, hi)];
  return [...path(m - k, items, lo + k, hi), mth(items, lo, lo + k)];
}
/** RFC 9162 §2.1.3.2 inclusion check of one entry against the root. */
export function verifyInclusion(entry, index, size, proof, root) {
  if (index < 0 || index >= size) return false;
  let fn = index;
  let sn = size - 1;
  let r = leafNode(entry);
  for (const p of proof) {
    if (sn === 0) return false;
    if (fn % 2 === 1 || fn === sn) {
      r = innerNode(p, r);
      while (fn % 2 === 0 && fn !== 0) {
        fn >>= 1;
        sn >>= 1;
      }
    } else r = innerNode(r, p);
    fn >>= 1;
    sn >>= 1;
  }
  return sn === 0 && eq(r, root);
}
export function proofFor({ topic, seq, entries, index }) {
  const e = entries[index];
  return {
    v: PROOF_SCHEMA,
    topic,
    seq: Number(seq),
    index,
    n: entries.length,
    length: Number(new DataView(e.buffer, e.byteOffset, 8).getBigUint64(0)),
    leaf: S.toHex(e.subarray(8)),
    path: path(index, entries, 0, entries.length).map(S.toHex),
  };
}

/** Check a key announcement kfirst..klast on the material topic (server side, before reusing it). */
export async function checkKeyAnnouncement(mirror, kfirst, klast, publicKey) {
  if (!Number.isInteger(kfirst) || !Number.isInteger(klast) || kfirst < 1 || klast < kfirst || klast - kfirst > 4) return false;
  const m = S.mirrorClient(mirror);
  const body = await m.get(`/api/v1/topics/${S.MATERIAL_TOPIC}/messages?sequencenumber=gte:${kfirst}&sequencenumber=lte:${klast}&limit=10&order=asc`);
  const rows = body?.messages ?? [];
  if (rows.length !== klast - kfirst + 1) return false;
  const tag = S.keyId(publicKey).slice(0, 8);
  const parts = [];
  for (const r of rows) {
    const f = S.parseFrame(new Uint8Array(Buffer.from(r.message, "base64")));
    if (!f || f.kind !== S.KIND.key || f.tag !== tag || f.index !== parts.length) return false;
    parts.push(f.payload);
  }
  return eq(S.concat(...parts), publicKey);
}
