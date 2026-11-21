import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_ACCOUNT_ADDRESS, LIVE_CONFIRM, RECORD_CONTRACT, SN_SEPOLIA, WRITE_CAP_PER_SESSION, friToStrk, strkToFri } from "./config.mjs";
import { STATEMENT_TAG, bindingHash, digestWords, normalizeDigest, recordValues, signingText, starknetStatement, u256Calldata } from "./statement.mjs";
import { keyFingerprint, newKeyPair, signRecord, verifyRecord } from "./pq.mjs";
import { maxFeeFromBounds, withinCap } from "./fees.mjs";
import { codeMatches, mintSession, openSession, sessionConfig, sessionCookie } from "./session.server.ts";
import { QUOTA_TABLE, assertStarknetKey, checkQuota, countWrite, quotaKey, resetQuotaMemory, type QuotaSql } from "./quota.server.ts";
import { nextNonce, markNonceUsed, serializeFor } from "./nonce.server.ts";
import { assertSepolia, keyFromEnv, recordCalls, writeStarknetRecord } from "./anchor.server.ts";
import { handleStarknetAnchor, handleStarknetSession, otherChainNamed } from "./http.server.ts";

const ORIGIN = "https://qvitrn.example";
const SECRET = "s".repeat(40);
const ENV = { STARKNET_SESSION_SECRET: SECRET, STARKNET_DESK_CODE: "person-two-code" };
const keys = newKeyPair(new Uint8Array(32).fill(7));
const digest = "ab".repeat(32);

function post(path: string, body: unknown, headers: Record<string, string> = {}) {
  return new Request(ORIGIN + path, { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN, host: "qvitrn.example", ...headers }, body: JSON.stringify(body) });
}

function signed(extra: Record<string, unknown> = {}, d = digest, label = "classic", deskId = "ada/desk") {
  return { chain: "starknet", seat: "2", digest: d, label, deskId, publicKey: keys.publicKey, signature: signRecord(keys.secretKey, { digest: d, label, deskId }), ...extra };
}

test("Starknet statements are domain-separated from Midnight", () => {
  assert.equal(STATEMENT_TAG, "qvitrn/starknet-action-guard@1");
  assert.notEqual(starknetStatement(["a", "b"]), starknetStatement(["a", "c"]));
  assert.match(starknetStatement(["x"]), /^[0-9a-f]{64}$/);
  assert.ok(signingText({ digest, label: "l", deskId: "d" }).includes(SN_SEPOLIA));
});

test("digests become readable u256 words", () => {
  assert.equal(normalizeDigest("0x" + "AB".repeat(32)), digest);
  assert.equal(normalizeDigest("ab"), "");
  assert.deepEqual(digestWords(digest), [BigInt("0x" + digest)]);
  const d384 = "cd".repeat(48);
  const words = digestWords(d384);
  assert.equal(words.length, 2);
  assert.equal(words[0].toString(16), "cd".repeat(32));
  assert.equal(words[1].toString(16), "cd".repeat(16));
  const [low, high] = u256Calldata(BigInt("0x" + digest));
  assert.equal((BigInt(high) << 128n) + BigInt(low), BigInt("0x" + digest));
});

test("ML-DSA-65 made in the browser verifies only over the exact digest, label and desk", () => {
  const sig = signRecord(keys.secretKey, { digest, label: "classic", deskId: "ada/desk" });
  assert.equal(verifyRecord(keys.publicKey, sig, { digest, label: "classic", deskId: "ada/desk" }), true);
  assert.equal(verifyRecord(keys.publicKey, sig, { digest: "cd".repeat(32), label: "classic", deskId: "ada/desk" }), false);
  assert.equal(verifyRecord(keys.publicKey, sig, { digest, label: "both", deskId: "ada/desk" }), false);
  assert.equal(verifyRecord(keys.publicKey, sig, { digest, label: "classic", deskId: "eve/desk" }), false);
  const other = newKeyPair(new Uint8Array(32).fill(9));
  assert.equal(verifyRecord(other.publicKey, sig, { digest, label: "classic", deskId: "ada/desk" }), false);
  assert.equal(verifyRecord(keys.publicKey, sig.slice(2), { digest, label: "classic", deskId: "ada/desk" }), false);
  assert.match(keyFingerprint(keys.publicKey), /^[0-9a-f]{64}$/);
});

test("the on-chain binding changes with the signature and the record moves no token", () => {
  const sigA = signRecord(keys.secretKey, { digest, label: "a", deskId: "" });
  const sigB = signRecord(keys.secretKey, { digest, label: "b", deskId: "" });
  const a = bindingHash({ digest, publicKey: keys.publicKey, signature: sigA });
  assert.notEqual(a, bindingHash({ digest, publicKey: keys.publicKey, signature: sigB }));
  const values = recordValues({ digest, binding: a });
  assert.deepEqual(values, [BigInt("0x" + digest), BigInt("0x" + a)]);
  const calls = recordCalls(DEFAULT_ACCOUNT_ADDRESS, values);
  assert.equal(calls.length, 2);
  for (const call of calls) {
    assert.equal(call.contractAddress, RECORD_CONTRACT);
    assert.equal(call.entrypoint, "approve");
    assert.equal(call.calldata[0], DEFAULT_ACCOUNT_ADDRESS, "the spender is the desk itself");
  }
});

test("fee cap math", () => {
  assert.equal(strkToFri("0.3"), 300000000000000000n);
  assert.equal(strkToFri("-1"), null);
  assert.equal(strkToFri("abc"), null);
  assert.equal(friToStrk(300000000000000000n), "0.3");
  const bound = maxFeeFromBounds({ l1_gas: { max_amount: 0n, max_price_per_unit: 5n }, l2_gas: { max_amount: 10n, max_price_per_unit: 3n }, l1_data_gas: { max_amount: 2n, max_price_per_unit: 4n } });
  assert.equal(bound, 38n);
  assert.equal(withinCap(38n, 38n), true);
  assert.equal(withinCap(39n, 38n), false);
  assert.equal(withinCap(0n, 38n), false);
});

test("write sessions need the server secret and the desk code", () => {
  assert.deepEqual(sessionConfig({}), { secret: false, code: false });
  assert.throws(() => mintSession({ fp: "a".repeat(64), deskId: "" }, {}));
  assert.equal(codeMatches("person-two-code", ENV), true);
  assert.equal(codeMatches("wrong", ENV), false);
  assert.equal(codeMatches("anything", {}), false);
  const { value } = mintSession({ fp: "a".repeat(64), deskId: "ada/desk" }, ENV, 1000);
  assert.equal(openSession(value, ENV, 2000)?.fp, "a".repeat(64));
  assert.equal(openSession(value, { STARKNET_SESSION_SECRET: "t".repeat(40) }, 2000), null, "another secret refuses it");
  assert.equal(openSession(value.replace(/^./, (c) => (c === "e" ? "f" : "e")), ENV, 2000), null, "a changed byte refuses it");
  assert.equal(openSession(value, ENV, 1000 + 9 * 60 * 60 * 1000), null, "expired");
  const cookie = sessionCookie(value, true);
  assert.match(cookie, /^qv_starknet_session=/);
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Strict/);
  assert.match(cookie, /Path=\/api\/rail\/starknet/);
  assert.match(cookie, /Secure/);
});

test("quota counts only accepted writes and says when it is not durable", async () => {
  resetQuotaMemory();
  const first = await checkQuota("sid1", {}, 0);
  assert.equal(first.ok, true);
  assert.equal(first.durable, false);
  assert.match(first.detail, /this server instance only/);
  for (let i = 0; i < WRITE_CAP_PER_SESSION; i += 1) await countWrite("sid1", {}, 0);
  assert.equal((await checkQuota("sid1", {}, 0)).ok, false);
  assert.equal((await checkQuota("sid2", {}, 0)).ok, true);
  assert.equal((await checkQuota("sid1", {}, 61 * 60 * 1000)).ok, true, "a new hour");
  resetQuotaMemory();
});

test("nonces are serialized per account", async () => {
  const order: number[] = [];
  const slow = serializeFor("0xA", async () => { await new Promise((r) => setTimeout(r, 20)); order.push(1); });
  const fast = serializeFor("0xa", async () => { order.push(2); });
  await Promise.all([slow, fast]);
  assert.deepEqual(order, [1, 2]);
  assert.equal(nextNonce("0xb", 5n), 5n);
  markNonceUsed("0xb", 5n);
  assert.equal(nextNonce("0xb", 5n), 6n, "a stale RPC nonce is not reused");
  assert.equal(nextNonce("0xb", 9n), 9n);
});

test("only SN_SEPOLIA is accepted before signing", async () => {
  const answer = (result: string) => (async () => new Response(JSON.stringify({ result }))) as unknown as typeof fetch;
  assert.equal(await assertSepolia("http://rpc", answer(SN_SEPOLIA)), SN_SEPOLIA);
  await assert.rejects(assertSepolia("http://rpc", answer("0x534e5f4d41494e")), /not SN_SEPOLIA/);
});

test("no key or a bad cap means no network call", async () => {
  let called = false;
  const spy = (async () => { called = true; return new Response("{}"); }) as unknown as typeof fetch;
  assert.equal(keyFromEnv({}), "");
  const noKey = await writeStarknetRecord([1n], {}, spy);
  assert.equal(noKey.ok, false);
  const badCap = await writeStarknetRecord([1n], { STARKNET_PRIVATE_KEY: "1".repeat(64), STARKNET_MAX_FEE_STRK: "zero" }, spy);
  assert.equal(badCap.ok, false);
  assert.equal(called, false);
});

test("the anchor endpoint refuses other chains, bad signatures and missing sessions", async () => {
  assert.notEqual(otherChainNamed({ chain: "hedera" }), "");
  assert.notEqual(otherChainNamed({ seat: "1" }), "");
  assert.equal(otherChainNamed({ chain: "starknet", seat: "2" }), "");
  let writes = 0;
  const deps = { env: ENV, now: () => 1000, write: async () => { writes += 1; return { ok: true, tx: "0x1", url: "u", capStrk: "0.3", detail: "ok" }; } };

  const noOrigin = new Request(ORIGIN + "/api/rail/starknet", { method: "POST", body: JSON.stringify(signed()) });
  assert.equal((await handleStarknetAnchor(noOrigin, deps)).status, 403);
  assert.equal((await handleStarknetAnchor(post("/api/rail/starknet", signed({ chain: "midnight" })), deps)).status, 403);
  const bad = signed();
  bad.label = "changed";
  assert.equal((await handleStarknetAnchor(post("/api/rail/starknet", bad), deps)).status, 400);

  const dry = await handleStarknetAnchor(post("/api/rail/starknet", signed()), deps);
  const dryBody = await dry.json();
  assert.equal(dry.status, 200);
  assert.equal(dryBody.dryRun, true);
  assert.equal(dryBody.pq.verified, true);
  assert.equal(dryBody.record.values[0], digest);
  assert.equal(dryBody.record.tokensMoved, "0");

  const noSession = await handleStarknetAnchor(post("/api/rail/starknet", signed({ confirm: LIVE_CONFIRM })), deps);
  assert.equal(noSession.status, 401);
  assert.equal(writes, 0);
});

test("a live write needs the session's own key, and only a submitted write is counted", async () => {
  resetQuotaMemory();
  const fp = keyFingerprint(keys.publicKey);
  const { value } = mintSession({ fp, deskId: "ada/desk" }, ENV, 1000);
  const cookie = { cookie: `qv_starknet_session=${encodeURIComponent(value)}` };
  const otherSession = mintSession({ fp: "f".repeat(64), deskId: "" }, ENV, 1000).value;

  let writes = 0;
  const ok = { env: ENV, now: () => 1000, write: async () => { writes += 1; return { ok: true, tx: "0xabc", url: "u", capStrk: "0.3", detail: "ok" }; } };
  const wrongKey = await handleStarknetAnchor(post("/api/rail/starknet", signed({ confirm: LIVE_CONFIRM }), { cookie: `qv_starknet_session=${encodeURIComponent(otherSession)}` }), ok);
  assert.equal(wrongKey.status, 403);
  assert.equal(writes, 0);

  const live = await handleStarknetAnchor(post("/api/rail/starknet", signed({ confirm: LIVE_CONFIRM }), cookie), ok);
  const liveBody = await live.json();
  assert.equal(live.status, 200);
  assert.equal(liveBody.tx, "0xabc");
  assert.equal(liveBody.quota.session, WRITE_CAP_PER_SESSION - 1);

  const failing = { env: ENV, now: () => 1000, write: async () => { throw new Error("rpc down"); } };
  const failed = await handleStarknetAnchor(post("/api/rail/starknet", signed({ confirm: LIVE_CONFIRM }), cookie), failing);
  assert.equal(failed.status, 502);
  const sid = openSession(value, ENV, 1000)!.sid;
  assert.equal((await checkQuota(sid, {}, 1000)).session, WRITE_CAP_PER_SESSION - 1, "a failed submit spends no quota");

  for (let i = 0; i < WRITE_CAP_PER_SESSION - 1; i += 1) await handleStarknetAnchor(post("/api/rail/starknet", signed({ confirm: LIVE_CONFIRM }), cookie), ok);
  const paused = await handleStarknetAnchor(post("/api/rail/starknet", signed({ confirm: LIVE_CONFIRM }), cookie), ok);
  assert.equal(paused.status, 429);
  assert.equal(writes, WRITE_CAP_PER_SESSION);
  resetQuotaMemory();
});

test("the session endpoint needs configuration and the desk code", async () => {
  const fingerprint = "a".repeat(64);
  assert.equal((await handleStarknetSession(post("/api/rail/starknet/session", { code: "x", fingerprint }), { env: {} })).status, 503);
  assert.equal((await handleStarknetSession(post("/api/rail/starknet/session", { code: "nope-nope", fingerprint }, { "x-forwarded-for": "10.0.0.1" }), { env: ENV })).status, 401);
  assert.equal((await handleStarknetSession(post("/api/rail/starknet/session", { chain: "hedera", code: "person-two-code", fingerprint }), { env: ENV })).status, 403);
  const opened = await handleStarknetSession(post("/api/rail/starknet/session", { code: "person-two-code", fingerprint }, { "x-forwarded-for": "10.0.0.2" }), { env: ENV });
  assert.equal(opened.status, 200);
  assert.match(opened.headers.get("set-cookie") || "", /qv_starknet_session=.*HttpOnly.*SameSite=Strict.*Path=\/api\/rail\/starknet/);
  for (let i = 0; i < 5; i += 1) await handleStarknetSession(post("/api/rail/starknet/session", { code: "bad-code-x", fingerprint }, { "x-forwarded-for": "10.0.0.3" }), { env: ENV });
  assert.equal((await handleStarknetSession(post("/api/rail/starknet/session", { code: "person-two-code", fingerprint }, { "x-forwarded-for": "10.0.0.3" }), { env: ENV })).status, 429);
});

/** A stand-in for action_guard_rail_quota that records every key and statement it is given. */
function stubTable(seed: Record<string, { window_start: string; writes: number; units: number }>) {
  const rows = new Map(Object.entries(seed).map(([k, v]) => [k, { ...v }]));
  const keys: string[] = [];
  const statements: string[] = [];
  const sql: QuotaSql = {
    async query<T>(text: string, params: unknown[] = []) {
      statements.push(text);
      const key = String(params[0]);
      keys.push(key);
      if (/^select/i.test(text.trim())) return (rows.has(key) ? [rows.get(key)] : []) as T[];
      if (/^insert/i.test(text.trim())) {
        const prev = rows.get(key);
        rows.set(key, { window_start: String(params[1]), writes: Number(params[2]), units: prev ? prev.units : 0 });
        return [] as T[];
      }
      throw new Error(`unexpected statement: ${text}`);
    },
  };
  return { sql, rows, keys, statements };
}

test("quota keys: every key sent to the table starts with starknet:", async () => {
  resetQuotaMemory();
  const t = stubTable({});
  await checkQuota("sid-abc", {}, 1000, t.sql);
  await countWrite("sid-abc", {}, 1000, t.sql);
  await checkQuota("sid-abc", {}, 1000, t.sql);
  assert.ok(t.keys.length >= 6);
  for (const key of t.keys) assert.ok(key.startsWith("starknet:"), key);
  for (const text of t.statements) {
    assert.match(text, new RegExp(QUOTA_TABLE));
    assert.match(text, /where k = \$1|values \(\$1/);
    assert.doesNotMatch(text, /\b(delete|truncate|like)\b/i);
  }
  assert.deepEqual([...t.rows.keys()].sort(), ["starknet:seat", "starknet:session:sid-abc"]);
  assert.equal((await checkQuota("sid-abc", {}, 1000, t.sql)).session, WRITE_CAP_PER_SESSION - 1);
});

test("quota keys: the helper refuses a key without the starknet: prefix", () => {
  assert.equal(quotaKey("seat"), "starknet:seat");
  assert.equal(quotaKey("session", "x1"), "starknet:session:x1");
  for (const bad of ["hedera:seat", "seat", "", "starknet:", "STARKNET:seat", "starknet:%", "midnight:starknet:seat"]) {
    assert.throws(() => assertStarknetKey(bad), /must start with "starknet:"/, bad);
  }
});

test("quota keys: Hedera rows in the shared table are untouched by Starknet check, count and reset", async () => {
  const hedera = {
    "hedera:10.0.0.9": { window_start: "2026-11-21T09:00:00.000Z", writes: 3, units: 7 },
    "hedera:nonce:0.0.123": { window_start: "2026-11-21T09:00:00.000Z", writes: 41, units: 0 },
  };
  const t = stubTable(hedera);
  await checkQuota("sid-h", {}, 1000, t.sql);
  await countWrite("sid-h", {}, 1000, t.sql);
  await countWrite("sid-h", {}, 1000, t.sql);
  resetQuotaMemory();
  for (const [k, v] of Object.entries(hedera)) assert.deepEqual(t.rows.get(k), v, k);
  assert.equal(t.keys.some((k) => !k.startsWith("starknet:")), false);
  assert.equal(t.rows.get("starknet:session:sid-h")?.writes, 2);
});
