// Offline tests for q-vitrn/seal@1 (node --test). A fake mirror serves the messages; no network.
import test from "node:test";
import assert from "node:assert/strict";
import { sha384 } from "@noble/hashes/sha2.js";
import * as S from "../../src/lib/qvitrn/seal-core.mjs";

const MAIN = "0.0.1", MAT = "0.0.2", BASE = "https://mirror.test";
function fakeMirror() {
  const topics = { [MAIN]: [], [MAT]: [] };
  let t = 1_700_000_000;
  const put = (topic, bytes) => {
    const seq = topics[topic].length + 1;
    topics[topic].push({ sequence_number: seq, consensus_timestamp: `${t++}.000000001`, message: Buffer.from(bytes).toString("base64") });
    return seq;
  };
  const fetchImpl = async (href) => {
    const u = new URL(href);
    const one = /^\/api\/v1\/topics\/([\d.]+)\/messages\/(\d+)$/.exec(u.pathname);
    if (one) {
      const row = topics[one[1]]?.[Number(one[2]) - 1];
      return { ok: !!row, status: row ? 200 : 404, json: async () => row };
    }
    const m = /^\/api\/v1\/topics\/([\d.]+)\/messages$/.exec(u.pathname);
    const [gte, lte] = u.searchParams.getAll("sequencenumber").map((x) => Number(x.split(":")[1]));
    const rows = (topics[m[1]] ?? []).filter((r) => r.sequence_number >= gte && r.sequence_number <= lte);
    return { ok: true, status: 200, json: async () => ({ messages: rows, links: { next: null } }) };
  };
  return { put, fetchImpl, topics };
}
const key = S.PROFILES["ML-DSA-65"].impl.keygen(new Uint8Array(32).fill(7));
const files = ["a", "bb", "ccc", "dddd"].map((x, i) => ({ name: `f${i}`, bytes: S.utf8(x.repeat(100)) }));
function sealInto(mir, { leaves = files.map((f) => S.fileLeaf(f.bytes)), mutate = (l) => l, keyInside = false, sigFlip = false } = {}) {
  let k = [];
  if (!keyInside) k = S.keyFrames("ML-DSA-65", key.publicKey).map((b) => mir.put(MAT, b));
  const root = S.merkleRoot(leaves);
  let sig = S.PROFILES["ML-DSA-65"].impl.sign(S.signedMessage({ profile: "ML-DSA-65", payer: "0.0.9", n: leaves.length, root }), key.secretKey);
  if (sigFlip) sig = Uint8Array.from(sig, (b, i) => (i === 5 ? b ^ 1 : b));
  let list = [...S.sigFrames(root, sig), ...S.leafFrames(root, leaves)];
  if (keyInside) list = [list[0], ...S.keyFrames("ML-DSA-65", key.publicKey), ...list.slice(1)];
  const seqs = mutate(list).map((b) => mir.put(MAT, b));
  if (keyInside) k = [seqs[1], seqs[2]];
  const c = S.commitment({ profile: "ML-DSA-65", root: S.toHex(root), n: leaves.length, payer: "0.0.9", mat: MAT, first: seqs[0], last: seqs[seqs.length - 1], key: S.keyId("ML-DSA-65", key.publicKey), kfirst: k[0], klast: k[k.length - 1], sig: S.toHex(sha384(sig)) });
  return mir.put(MAIN, S.utf8(c));
}
const run = (mir, seq, f = files) => S.verifySeal({ mirror: BASE, topic: MAIN, seq, files: f, fetchImpl: mir.fetchImpl });
const code = async (p) => p.then(() => "PASS", (e) => e.code);

test("valid batch passes with every file", async () => {
  const mir = fakeMirror();
  const r = await run(mir, sealInto(mir));
  assert.equal(r.files.length, 4);
  assert.ok(r.contacted.every((u) => u.startsWith(BASE)));
});
test("one-byte edit fails", async () => {
  const mir = fakeMirror();
  const seq = sealInto(mir);
  const bad = Uint8Array.from(files[1].bytes);
  bad[3] ^= 1;
  assert.equal(await code(run(mir, seq, [{ name: "x", bytes: bad }])), "FILE_NOT_IN_BATCH");
});
test("missing, reordered and duplicated chunks fail", async () => {
  for (const [mut, want] of [[(l) => l.filter((_, i) => i !== 1), "MISSING_CHUNK"], [(l) => [l[0], l[2], l[1], ...l.slice(3)], "CHUNK_ORDER"], [(l) => [l[0], l[0], ...l.slice(1)], "DUPLICATE_CHUNK"]]) {
    const mir = fakeMirror();
    assert.equal(await code(run(mir, sealInto(mir, { mutate: mut }))), want);
  }
});
test("key first seen inside the seal fails", async () => {
  const mir = fakeMirror();
  assert.equal(await code(run(mir, sealInto(mir, { keyInside: true }))), "KEY_NOT_FIRST");
});
test("empty-string hash and zero-length leaves fail", async () => {
  for (const l of [S.EMPTY_STRING_SHA384, S.EMPTY_FILE_LEAF]) {
    const mir = fakeMirror();
    assert.equal(await code(run(mir, sealInto(mir, { leaves: [l, S.fileLeaf(files[0].bytes)] }), [])), "EMPTY_COVERAGE");
  }
});
test("flipped signature byte fails", async () => {
  const mir = fakeMirror();
  assert.equal(await code(run(mir, sealInto(mir, { sigFlip: true }))), "BAD_SIGNATURE");
});
test("empty file is refused", async () => {
  const mir = fakeMirror();
  assert.equal(await code(run(mir, sealInto(mir), [{ name: "e", bytes: new Uint8Array() }])), "EMPTY_FILE");
});
test("mirror client refuses any other host", async () => {
  const m = S.mirrorClient(BASE, async () => assert.fail("must not fetch"));
  await assert.rejects(m.get("https://qvitrn.vercel.app/api/verify"), (e) => e.code === "NON_MIRROR_HOST");
});
test("RFC 9162 inclusion for every size 1..40", () => {
  for (let n = 1; n <= 40; n++) {
    const leaves = [...Array(n)].map((_, i) => S.fileLeaf(S.utf8(`x${i}`)));
    const root = S.merkleRoot(leaves);
    for (let i = 0; i < n; i++) assert.ok(S.verifyInclusion(leaves[i], i, n, S.inclusionPath(leaves, i), root));
  }
});
test("tools/verify.mjs is generated from the core", async () => {
  const { execFileSync } = await import("node:child_process");
  execFileSync(process.execPath, [new URL("./build-verify.mjs", import.meta.url).pathname, "--check"]);
});
