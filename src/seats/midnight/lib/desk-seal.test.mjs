// @ts-nocheck
import assert from "node:assert/strict";
import test from "node:test";
import { ml_dsa87 } from "@noble/post-quantum/ml-dsa.js";
import { slh_dsa_sha2_256f } from "@noble/post-quantum/slh-dsa.js";
import { PGlite } from "@electric-sql/pglite";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildMidnightPayload,
  checkMidnightPayload,
  midnightSealStatement,
  midnightSignBytes,
  normalizeSealFields,
} from "./desk-statement.mjs";
import { midnightDeskKeys, signMidnightStatement, verifyMidnightStatement } from "./desk-keys.mjs";
import { midnightPqSeeds } from "./desk-config.mjs";
import { handleMidnightAnchor, handleMidnightKeys, handleMidnightSession, handleMidnightVerify, resetMidnightKeyCache } from "./desk-http.mjs";
import { resetMidnightMemory, takeMidnightWrite, useMidnightNonce, MIDNIGHT_IP_WRITES, releaseMidnightWrite } from "./desk-limit.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
// Test-only seed. Not a real key.
const ENV = { MIDNIGHT_SEED_HEX: "11".repeat(32), VERCEL_ENV: "production" };
const ORIGIN = "https://qvitrn.vercel.app";
const EVIDENCE = `sha384:${"ab".repeat(48)}`;

function fields(extra = {}) {
  return { deskId: "ada/ledger", kind: "classic", label: "classic", repository: "ada/ledger", decision: "PROPOSED", head: "a".repeat(40), evidenceDigest: EVIDENCE, nonce: "0f".repeat(16), ...extra };
}

function req(pathname, body, { origin = ORIGIN, header = true, cookie = "", method = "POST", ip = "203.0.113.7" } = {}) {
  const headers = new Headers({ "content-type": "application/json", host: "qvitrn.vercel.app", "x-forwarded-proto": "https", "x-real-ip": ip });
  if (origin) headers.set("origin", origin);
  if (header) headers.set("x-midnight-desk", "1");
  if (cookie) headers.set("cookie", cookie);
  return new Request(`${ORIGIN}${pathname}`, { method, headers, body: method === "GET" ? undefined : JSON.stringify(body) });
}

const keys = midnightDeskKeys(midnightPqSeeds(ENV));

test("statement is exactly 32 bytes, domain-tagged, and length-prefixed", () => {
  const f = normalizeSealFields(fields());
  assert.equal(f.ok, true);
  const s = midnightSealStatement(f.fields);
  assert.match(s, /^[0-9a-f]{64}$/);
  assert.equal(Buffer.from(s, "hex").length, 32);
  // Moving a character between fields changes the statement (no join ambiguity).
  const a = midnightSealStatement({ ...f.fields, label: "ab", repository: "c/d" });
  const b = midnightSealStatement({ ...f.fields, label: "a", repository: "bc/d" });
  assert.notEqual(a, b);
  assert.throws(() => midnightSignBytes(s.slice(2)));
  assert.throws(() => midnightSignBytes(`${s}00`));
});

test("an empty desk cannot make a policy seal", () => {
  assert.equal(normalizeSealFields(fields({ evidenceDigest: "" })).ok, false);
  assert.equal(normalizeSealFields(fields({ evidenceDigest: "ab".repeat(32) })).ok, false);
  assert.equal(normalizeSealFields(fields({ repository: "" })).ok, false);
  assert.equal(normalizeSealFields(fields({ decision: "commit" })).ok, false);
  assert.equal(normalizeSealFields(fields({ kind: "commit", decision: "DENIED" })).ok, false);
  assert.equal(normalizeSealFields(fields({ kind: "merge-allowed", decision: "HELD" })).ok, false);
  assert.equal(normalizeSealFields({ kind: "public", label: "x", nonce: "0f".repeat(16), evidenceDigest: "cd".repeat(32), decision: "PROPOSED" }).ok, false);
  assert.equal(normalizeSealFields({ kind: "public", label: "x", nonce: "0f".repeat(16), evidenceDigest: "cd".repeat(32) }).ok, true);
});

test("the payload binds the statement and both signature digests, and nothing else passes", () => {
  const f = normalizeSealFields(fields({ kind: "everything", label: "everything" })).fields;
  const s = midnightSealStatement(f);
  const signed = signMidnightStatement(keys, s);
  const payload = buildMidnightPayload(f, s, signed.pq);
  assert.equal(checkMidnightPayload(payload, s).ok, true);
  assert.ok(payload.includes(s));
  assert.equal(checkMidnightPayload(payload, "00".repeat(32)).ok, false);
  assert.equal(checkMidnightPayload(payload.replace('"PROPOSED"', '"HELD"'), s).ok, false);
  assert.equal(checkMidnightPayload(payload.replace('"preview"', '"mainnet"'), s).ok, false);
  assert.equal(checkMidnightPayload(`${payload} `, s).ok, false);
  assert.equal(checkMidnightPayload(payload.replace(/"sig":"[0-9a-f]{96}"/, '"sig":"00"'), s).ok, false);
  const huge = buildMidnightPayload({ ...f, label: "x".repeat(80) }, s, signed.pq).replace("everything", "e".repeat(3000));
  assert.equal(checkMidnightPayload(huge, s).ok, false);
});

test("ML-DSA-87 and SLH-DSA-SHA2-256f both sign the same bytes; verify uses only the desk keys", () => {
  const s = midnightSealStatement(normalizeSealFields(fields()).fields);
  const signed = signMidnightStatement(keys, s);
  assert.equal(Buffer.from(signed.signatures.mlDsa87, "base64").length, 4627);
  assert.equal(Buffer.from(signed.signatures.slhDsa, "base64").length, 49856);
  assert.equal(verifyMidnightStatement(keys, s, signed.signatures, signed.pq).ok, true);
  // Same keys on every load of the same seed.
  const again = midnightDeskKeys(midnightPqSeeds(ENV));
  assert.deepEqual(Buffer.from(again.dsa.publicKey), Buffer.from(keys.dsa.publicKey));
  // A foreign pair that verifies under its own keys is refused.
  const bytes = midnightSignBytes(s);
  const foreign = { dsa: ml_dsa87.keygen(), slh: slh_dsa_sha2_256f.keygen() };
  const forged = { mlDsa87: Buffer.from(ml_dsa87.sign(bytes, foreign.dsa.secretKey)).toString("base64"), slhDsa: Buffer.from(slh_dsa_sha2_256f.sign(bytes, foreign.slh.secretKey)).toString("base64") };
  assert.equal(verifyMidnightStatement(foreign, s, forged).ok, true, "sanity: forged pair is internally valid");
  assert.equal(verifyMidnightStatement(keys, s, forged).ok, false);
  // One half alone is not enough; a tampered half fails.
  assert.equal(verifyMidnightStatement(keys, s, { mlDsa87: signed.signatures.mlDsa87 }).ok, false);
  assert.equal(verifyMidnightStatement(keys, s, { mlDsa87: signed.signatures.mlDsa87, slhDsa: forged.slhDsa }).ok, false);
  assert.equal(verifyMidnightStatement(keys, "00".repeat(32), signed.signatures).ok, false);
});

test("anchor: forged origin, missing desk header, and other chains are refused before anything runs", async () => {
  resetMidnightMemory();
  let submits = 0;
  const deps = { env: ENV, submit: async () => { submits += 1; return { ok: true, hash: "ab".repeat(32), detail: "ok" }; } };
  const f = normalizeSealFields(fields()).fields;
  const body = { fields: f, statement: midnightSealStatement(f), confirm: "midnight-preview-move" };
  assert.equal((await handleMidnightAnchor(req("/api/rail/midnight", body, { origin: "https://evil.example" }), deps)).status, 403);
  assert.equal((await handleMidnightAnchor(req("/api/rail/midnight", body, { origin: "" }), deps)).status, 403);
  assert.equal((await handleMidnightAnchor(req("/api/rail/midnight", body, { header: false }), deps)).status, 403);
  for (const chain of ["hedera", "starknet"]) {
    const res = await handleMidnightAnchor(req("/api/rail/midnight", { ...body, chain }), deps);
    assert.equal(res.status, 403);
    assert.match((await res.json()).detail, /does not write/);
  }
  assert.equal((await handleMidnightAnchor(req("/api/rail/midnight", { ...body, seat: "3" }), deps)).status, 403);
  assert.equal(submits, 0);
});

test("anchor: statement must be exactly 32 bytes and match the fields", async () => {
  const deps = { env: ENV, submit: async () => assert.fail("must not submit") };
  const f = normalizeSealFields(fields()).fields;
  const s = midnightSealStatement(f);
  for (const statement of [s.slice(0, 62), `${s}aa`, s.toUpperCase(), "11".repeat(32)]) {
    const res = await handleMidnightAnchor(req("/api/rail/midnight", { fields: f, statement, confirm: "midnight-preview-move" }), deps);
    assert.equal(res.status, 400);
  }
  const empty = await handleMidnightAnchor(req("/api/rail/midnight", { fields: { ...f, evidenceDigest: "" }, statement: s }), deps);
  assert.equal(empty.status, 422);
});

test("anchor: dry run is the default and signs before anything is sent", async () => {
  resetMidnightKeyCache();
  let submits = 0;
  const deps = { env: ENV, submit: async () => { submits += 1; return { ok: true, hash: "ab".repeat(32), detail: "ok" }; } };
  const f = normalizeSealFields(fields()).fields;
  const s = midnightSealStatement(f);
  const res = await handleMidnightAnchor(req("/api/rail/midnight", { fields: f, statement: s }), deps);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.dryRun, true);
  assert.equal(body.tx, undefined);
  assert.equal(checkMidnightPayload(body.payload, s).ok, true);
  assert.equal(verifyMidnightStatement(keys, s, body.signatures, JSON.parse(body.payload).pq).ok, true);
  assert.equal(submits, 0);
});

test("anchor: live needs a Midnight session for the same desk; the payload sent is the bound one; replay is refused; failure is non-2xx", async () => {
  resetMidnightMemory();
  const sent = [];
  let fail = false;
  const deps = { env: ENV, submit: async (payload) => { sent.push(payload); return fail ? { ok: false, detail: "node refused" } : { ok: true, hash: "cd".repeat(32), detail: "Deployed." }; } };
  const f = normalizeSealFields(fields()).fields;
  const s = midnightSealStatement(f);
  const live = { fields: f, statement: s, confirm: "midnight-preview-move" };

  const noSession = await handleMidnightAnchor(req("/api/rail/midnight", live), deps);
  assert.equal(noSession.status, 401);
  // A cookie from another rail is not a Midnight session.
  assert.equal((await handleMidnightAnchor(req("/api/rail/midnight", live, { cookie: "ag_rail_midnight=raw.e30" }), deps)).status, 401);

  const forgedSession = await handleMidnightSession(req("/api/rail/midnight/session", { deskId: "ada/ledger" }, { origin: "https://evil.example" }), deps);
  assert.equal(forgedSession.status, 403);
  const otherSeat = await handleMidnightSession(req("/api/rail/midnight/session", { deskId: "ada/ledger", chain: "hedera" }), deps);
  assert.equal(otherSeat.status, 403);
  const issued = await handleMidnightSession(req("/api/rail/midnight/session", { deskId: "ada/ledger" }), deps);
  assert.equal(issued.status, 200);
  const setCookie = issued.headers.get("set-cookie");
  assert.match(setCookie, /mn_desk_session=.*HttpOnly; SameSite=Strict; Path=\/api\/rail\/midnight/);
  assert.match(setCookie, /Secure/);
  const cookie = setCookie.split(";")[0];

  const otherDesk = await handleMidnightSession(req("/api/rail/midnight/session", { deskId: "eve/other" }), deps);
  const otherCookie = otherDesk.headers.get("set-cookie").split(";")[0];
  assert.equal((await handleMidnightAnchor(req("/api/rail/midnight", live, { cookie: otherCookie }), deps)).status, 403);

  const ok = await handleMidnightAnchor(req("/api/rail/midnight", live, { cookie }), deps);
  assert.equal(ok.status, 200);
  const okBody = await ok.json();
  assert.equal(okBody.tx, "cd".repeat(32));
  assert.equal(sent.length, 1);
  assert.equal(checkMidnightPayload(sent[0], s).ok, true);
  assert.equal(JSON.parse(sent[0]).statement, s);

  const replay = await handleMidnightAnchor(req("/api/rail/midnight", live, { cookie }), deps);
  assert.equal(replay.status, 409);
  assert.equal(sent.length, 1);

  fail = true;
  const f2 = normalizeSealFields(fields({ nonce: "1e".repeat(16) })).fields;
  const failed = await handleMidnightAnchor(req("/api/rail/midnight", { fields: f2, statement: midnightSealStatement(f2), confirm: "midnight-preview-move" }, { cookie }), deps);
  assert.equal(failed.status, 502);
  assert.equal((await failed.json()).ok, false);
});

test("anchor: per-address quota returns 429 without submitting", async () => {
  resetMidnightMemory();
  let submits = 0;
  const deps = { env: ENV, submit: async () => { submits += 1; return { ok: true, hash: "ef".repeat(32), detail: "ok" }; } };
  const issued = await handleMidnightSession(req("/api/rail/midnight/session", { deskId: "ada/ledger" }, { ip: "198.51.100.9" }), deps);
  const cookie = issued.headers.get("set-cookie").split(";")[0];
  let last;
  for (let i = 0; i <= MIDNIGHT_IP_WRITES; i += 1) {
    const f = normalizeSealFields(fields({ nonce: i.toString(16).padStart(32, "0") })).fields;
    last = await handleMidnightAnchor(req("/api/rail/midnight", { fields: f, statement: midnightSealStatement(f), confirm: "midnight-preview-move" }, { cookie, ip: "198.51.100.9" }), deps);
  }
  assert.equal(last.status, 429);
  assert.equal(submits, MIDNIGHT_IP_WRITES);
});

test("anchor: failed writes give their quota slot back; only landed writes count", async () => {
  resetMidnightMemory();
  let landed = false;
  let submits = 0;
  const deps = { env: ENV, submit: async () => { submits += 1; return landed ? { ok: true, hash: "ef".repeat(32), detail: "ok" } : { ok: false, detail: "node refused" }; } };
  const issued = await handleMidnightSession(req("/api/rail/midnight/session", { deskId: "ada/ledger" }, { ip: "198.51.100.10" }), deps);
  const cookie = issued.headers.get("set-cookie").split(";")[0];
  const press = async (i) => {
    const f = normalizeSealFields(fields({ nonce: (1000 + i).toString(16).padStart(32, "0") })).fields;
    return handleMidnightAnchor(req("/api/rail/midnight", { fields: f, statement: midnightSealStatement(f), confirm: "midnight-preview-move" }, { cookie, ip: "198.51.100.10" }), deps);
  };
  for (let i = 0; i < MIDNIGHT_IP_WRITES + 3; i += 1) assert.equal((await press(i)).status, 502);
  landed = true;
  for (let i = 100; i < 100 + MIDNIGHT_IP_WRITES; i += 1) assert.equal((await press(i)).status, 200);
  assert.equal((await press(999)).status, 429);
  assert.equal(submits, 2 * MIDNIGHT_IP_WRITES + 3);
});

test("anchor: a pending submit keeps its quota slot, since it may still land", async () => {
  resetMidnightMemory();
  const deps = { env: ENV, submit: async () => ({ ok: false, pending: true, detail: "sent, not yet seen" }) };
  const issued = await handleMidnightSession(req("/api/rail/midnight/session", { deskId: "ada/ledger" }, { ip: "198.51.100.11" }), deps);
  const cookie = issued.headers.get("set-cookie").split(";")[0];
  const press = async (i) => {
    const f = normalizeSealFields(fields({ nonce: (5000 + i).toString(16).padStart(32, "0") })).fields;
    return handleMidnightAnchor(req("/api/rail/midnight", { fields: f, statement: midnightSealStatement(f), confirm: "midnight-preview-move" }, { cookie, ip: "198.51.100.11" }), deps);
  };
  for (let i = 0; i < MIDNIGHT_IP_WRITES; i += 1) assert.equal((await press(i)).status, 503);
  assert.equal((await press(99)).status, 429);
});

test("verify rejects foreign keys and tampered payloads; keys endpoint publishes the pinned pair", async () => {
  const deps = { env: ENV };
  const f = normalizeSealFields(fields()).fields;
  const s = midnightSealStatement(f);
  const signed = signMidnightStatement(keys, s);
  const payload = buildMidnightPayload(f, s, signed.pq);
  const good = await handleMidnightVerify(req("/api/rail/midnight/verify", { statement: s, signatures: signed.signatures, payload }), deps);
  assert.equal(good.status, 200);
  const bytes = midnightSignBytes(s);
  const foreign = { dsa: ml_dsa87.keygen(), slh: slh_dsa_sha2_256f.keygen() };
  const forged = { mlDsa87: Buffer.from(ml_dsa87.sign(bytes, foreign.dsa.secretKey)).toString("base64"), slhDsa: Buffer.from(slh_dsa_sha2_256f.sign(bytes, foreign.slh.secretKey)).toString("base64") };
  const bad = await handleMidnightVerify(req("/api/rail/midnight/verify", { statement: s, signatures: forged, publicKey: Buffer.from(foreign.dsa.publicKey).toString("base64") }), deps);
  assert.equal(bad.status, 400);
  const tampered = await handleMidnightVerify(req("/api/rail/midnight/verify", { statement: s, signatures: signed.signatures, payload: payload.replace("classic", "hybrid") }), deps);
  assert.equal(tampered.status, 400);
  const published = await (await handleMidnightKeys(req("/api/rail/midnight", null, { method: "GET" }), deps)).json();
  assert.equal(published.keys.mlDsa87.publicKey, Buffer.from(keys.dsa.publicKey).toString("base64"));
  assert.equal(JSON.stringify(published).includes(ENV.MIDNIGHT_SEED_HEX), false);
});

test("no desk seed: nothing is signed or sent", async () => {
  resetMidnightKeyCache();
  const f = normalizeSealFields(fields()).fields;
  const res = await handleMidnightAnchor(req("/api/rail/midnight", { fields: f, statement: midnightSealStatement(f) }), { env: {}, submit: async () => assert.fail("no submit") });
  assert.equal(res.status, 503);
  resetMidnightKeyCache();
});

test("database quota and nonce are atomic upserts (PGlite)", async () => {
  const db = new PGlite();
  await db.exec(fs.readFileSync(path.join(here, "../../../../migrations/0006_midnight_desk.sql"), "utf8"));
  const sql = { query: async (text, params) => (await db.query(text, params)).rows };
  const now = Date.now();
  const results = await Promise.all(Array.from({ length: MIDNIGHT_IP_WRITES + 4 }, () => takeMidnightWrite({ sql, ip: "192.0.2.1", now })));
  assert.equal(results.filter((r) => r.ok).length, MIDNIGHT_IP_WRITES);
  const later = await takeMidnightWrite({ sql, ip: "192.0.2.1", now: now + 61 * 60 * 1000 });
  assert.equal(later.ok, true);
  const n = "ab".repeat(16);
  const twice = await Promise.all([useMidnightNonce({ sql, nonce: n }), useMidnightNonce({ sql, nonce: n })]);
  assert.equal(twice.filter((r) => r.ok).length, 1);
  assert.equal(twice.find((r) => !r.ok).replay, true);
  // A reservation released after a failed write frees exactly one slot; parallel takes still stop at the cap.
  const t0 = now + 3 * 60 * 60 * 1000;
  const first = await Promise.all(Array.from({ length: MIDNIGHT_IP_WRITES + 3 }, () => takeMidnightWrite({ sql, ip: "192.0.2.2", now: t0 })));
  assert.equal(first.filter((r) => r.ok).length, MIDNIGHT_IP_WRITES);
  assert.equal(await releaseMidnightWrite({ sql, ip: "192.0.2.2", now: t0 }), true);
  const refill = await Promise.all(Array.from({ length: 4 }, () => takeMidnightWrite({ sql, ip: "192.0.2.2", now: t0 })));
  assert.equal(refill.filter((r) => r.ok).length, 1);
  const broken = { query: async () => { throw new Error("down"); } };
  assert.equal((await takeMidnightWrite({ sql: broken, ip: "x", now })).ok, false);
  assert.equal((await useMidnightNonce({ sql: broken, nonce: "cd".repeat(16) })).ok, false);
  await db.close();
});
