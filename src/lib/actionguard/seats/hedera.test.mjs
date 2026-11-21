// @ts-nocheck
// Hedera seat (Person 3) independence and live-write checks. No network, no chain writes.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { secp256k1 } from "@noble/curves/secp256k1.js";
import { PGlite } from "@electric-sql/pglite";
import * as sdk from "@hiero-ledger/sdk";
import { DEFAULT_SEAT_WRITERS, HEDERA_COOKIE_PATHS, HEDERA_SEAT_LIMITS, isOtherSeat, maxFeeTinybar, seatOperatorId, seatTopicId, seatWriters } from "./hedera/config.mjs";
import { isTrustedTopicWriter, messagePayer, trustedTopicWriters, PRODUCT_OPERATOR_ID, BACKUP_DESK_ID } from "../../qvitrn/topic-trust.mjs";
import { PAYER_ONCE_PREFIX, memoryOnce, sqlOnce } from "../../qvitrn/payer-once.mjs";
import { HEDERA_KEY_PREFIX, memoryStore, sqlStore } from "./hedera/store.mjs";
import { issueChallenge, issueSession, openChallenge, openSession, readCookieValue, sessionCookies, sessionKey } from "./hedera/session.mjs";
import { personalSignHash, recoverSigner, verifyAccountSignature } from "./hedera/account-sig.mjs";
import { checkHederaWrite } from "./hedera/gate.mjs";
import { relayTransferProblem } from "../../qvitrn/relay-check.mjs";
import { handleActionGuard } from "../http.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const src = path.join(here, "..", "..", "..");
const seatDir = path.join(here, "hedera");
const NOW = 1_800_000_000_000;
const WRITER = DEFAULT_SEAT_WRITERS[0];
const DIGEST = "ab".repeat(32);

function nonce(i = 0) {
  return `n${String(i).padStart(4, "0")}${"a".repeat(20)}`;
}

function liveBody(i = 0, extra = {}) {
  return { chain: "hedera", seat: "3", digest: DIGEST, amount: 1, confirm: "testnet-move", nonce: nonce(i), ...extra };
}

function deps(over = {}) {
  return { store: memoryStore(), production: false, env: {}, ...over };
}

function input(over = {}) {
  return { sameOrigin: true, body: liveBody(), session: { account: WRITER, exp: NOW + 60_000 }, ip: "198.51.100.7", now: NOW, ...over };
}

test("hedera code is testnet only", () => {
  for (const name of fs.readdirSync(seatDir)) {
    const text = fs.readFileSync(path.join(seatDir, name), "utf8");
    assert.doesNotMatch(text, /forMainnet|mainnet-public|mainnet\.mirrornode/i, name);
  }
});

// ---------- writers ----------

test("only desk accounts are trusted topic writers by default", () => {
  assert.deepEqual(trustedTopicWriters({}), [PRODUCT_OPERATOR_ID, BACKUP_DESK_ID]);
  assert.equal(isTrustedTopicWriter("0.0.4242", { HEDERA_OPERATOR_ID: "0.0.4242" }), true, "a configured operator is trusted");
  assert.equal(isTrustedTopicWriter("0.0.10015230", {}), true);
  assert.equal(isTrustedTopicWriter("0.0.11396212", {}), false);
  assert.equal(isTrustedTopicWriter("0.0.11360721", {}), false);
  assert.equal(isTrustedTopicWriter("0.0.11367831", { HEDERA_TRUSTED_WRITERS: "0.0.11367831, junk" }), true);
  assert.equal(isTrustedTopicWriter("", {}), false);
});

test("messagePayer reads plain and chunked mirror rows", () => {
  assert.equal(messagePayer({ payer_account_id: "0.0.5" }), "0.0.5");
  assert.equal(messagePayer({ chunk_info: { initial_transaction_id: { account_id: "0.0.6" } } }), "0.0.6");
  assert.equal(messagePayer(null), "");
});

test("live-write list: default owner wallets, empty env turns it off", () => {
  assert.deepEqual(seatWriters({}), [...DEFAULT_SEAT_WRITERS]);
  assert.deepEqual(seatWriters({ HEDERA_SEAT_WRITERS: "" }), []);
  assert.deepEqual(seatWriters({ HEDERA_SEAT_WRITERS: "0.0.7, bad, 0.0.8" }), ["0.0.7", "0.0.8"]);
  assert.deepEqual(seatWriters({ HEDERA_RAIL_WRITERS: "" }), [...DEFAULT_SEAT_WRITERS], "the PR #4 name is not read");
});

test("seat env names: own operator, fee cap and topic", () => {
  assert.equal(seatOperatorId({}), "0.0.10015230");
  assert.equal(seatOperatorId({ HEDERA_OPERATOR_ID: "0.0.77" }), "0.0.77");
  assert.equal(seatOperatorId({ HEDERA_OPERATOR_ID: "junk" }), "0.0.10015230");
  assert.equal(maxFeeTinybar({}), 3_000_000);
  assert.equal(maxFeeTinybar({ HEDERA_TOPIC_MAX_FEE_TINYBAR: "500000000" }), 3_000_000, "above 1 HBAR is refused");
  assert.equal(maxFeeTinybar({ HEDERA_TOPIC_MAX_FEE_TINYBAR: "2000000" }), 2_000_000);
  assert.equal(seatTopicId({ ACTION_GUARD_TOPIC_ID: "not-a-topic" }), "0.0.11345042");
  for (const other of ["1", "2", "midnight", "starknet", "person 1"]) assert.equal(isOtherSeat(other), true, other);
  for (const mine of ["", "3", "hedera", "person 3"]) assert.equal(isOtherSeat(mine), false, mine);
});

// ---------- store ----------

test("memory store: caps, window reset, one-time keys", async () => {
  const store = memoryStore();
  const t = { writeCap: 2, unitCap: 5, units: 2, windowMs: 1000, now: NOW };
  assert.equal(await store.take("k", t), true);
  assert.equal(await store.take("k", t), true);
  assert.equal(await store.take("k", t), false);
  assert.equal(await store.take("k", { ...t, now: NOW + 1000 }), true);
  assert.equal(await store.take("u", { ...t, units: 6 }), false);
  assert.equal(await store.claimOnce("n", 1000, NOW), true);
  assert.equal(await store.claimOnce("n", 1000, NOW + 10), false);
  assert.equal(await store.claimOnce("n", 1000, NOW + 1000), true);
});

/** PGlite with main's migration 0005 applied (the only table the Hedera seat store uses). */
async function quotaDb() {
  const db = new PGlite();
  await db.exec(fs.readFileSync(path.join(src, "..", "migrations", "0005_action_guard_rail_quota.sql"), "utf8"));
  const sql = { query: async (text, params = []) => (await db.query(text, params)).rows };
  return { db, sql };
}

test("postgres store is atomic under parallel requests, on main's action_guard_rail_quota (PGlite)", async () => {
  const { db, sql } = await quotaDb();
  const store = sqlStore(sql);
  const t = { writeCap: 6, unitCap: 20, units: 1, windowMs: 60_000, now: NOW };
  const results = await Promise.all(Array.from({ length: 15 }, () => store.take("acct:x", t)));
  assert.equal(results.filter(Boolean).length, 6);
  assert.equal(await store.take("acct:x", { ...t, now: NOW + 60_000 }), true, "a new window starts over");
  assert.equal(await store.take("units", { ...t, units: 21 }), false);
  const claims = await Promise.all(Array.from({ length: 5 }, () => store.claimOnce("nonce:z", 1000, NOW)));
  assert.equal(claims.filter(Boolean).length, 1);
  assert.equal(await store.claimOnce("nonce:z", 1000, NOW + 1001), true, "an expired key can be claimed again");
  const keys = (await db.query("select k from action_guard_rail_quota order by k")).rows.map((row) => row.k);
  assert.ok(keys.length > 0 && keys.every((k) => k.startsWith("hedera:")), keys.join(","));
  await db.query("insert into action_guard_rail_quota (k, window_start, writes, units) values ('starknet:198.51.100.7', now(), 3, 3)");
  assert.equal(await store.take("ip:198.51.100.7", t), true, "another seat's shared-rail row is a different key");
  const other = (await db.query("select writes from action_guard_rail_quota where k = 'starknet:198.51.100.7'")).rows[0];
  assert.equal(other.writes, 3, "the Hedera store never changes another seat's row");
  const tables = (await db.query("select table_name from information_schema.tables where table_schema = 'public' order by 1")).rows.map((row) => row.table_name);
  assert.deepEqual(tables, ["action_guard_rail_quota"], "no new table");
  await db.close();
});

// ---------- session ----------

test("challenge and session tokens are bound, signed and expire", () => {
  const key = sessionKey({ HEDERA_SEAT_SESSION_KEY: "k1" }, true);
  const other = sessionKey({ HEDERA_SEAT_SESSION_KEY: "k2" }, true);
  assert.equal(sessionKey({}, true), null, "production without a key refuses");
  assert.equal(sessionKey({ ACTION_GUARD_COOKIE_KEY: "shared" }, true), null, "the shared Action Guard cookie key is not used");
  const issued = issueChallenge({ account: WRITER, site: "qvitrn.vercel.app", key, now: NOW });
  assert.equal(issued.ok, true);
  assert.match(issued.message, /account: 0\.0\.11353312/);
  const opened = openChallenge(issued.challenge, { key, site: "qvitrn.vercel.app", now: NOW + 1000 });
  assert.equal(opened.account, WRITER);
  assert.equal(opened.message, issued.message);
  assert.equal(openChallenge(issued.challenge, { key, site: "evil.example", now: NOW }), null);
  assert.equal(openChallenge(issued.challenge, { key: other, site: "qvitrn.vercel.app", now: NOW }), null);
  assert.equal(openChallenge(issued.challenge, { key, site: "qvitrn.vercel.app", now: NOW + 10 * 60_000 }), null);
  const [body, tag] = issued.challenge.split(".");
  const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body, "base64url").toString()), a: "0.0.9" })).toString("base64url");
  assert.equal(openChallenge(`${forged}.${tag}`, { key, site: "qvitrn.vercel.app", now: NOW }), null);
  const session = issueSession({ account: WRITER, key, now: NOW });
  assert.deepEqual(openSession(session.token, { key, now: NOW + 1 }), { account: WRITER, exp: session.exp });
  assert.equal(openSession(session.token, { key: other, now: NOW + 1 }), null);
  assert.equal(openSession(session.token, { key, now: session.exp }), null);
  assert.equal(openSession(issued.challenge, { key, now: NOW }), null, "a challenge is not a session");
  const cookies = sessionCookies(session.token, { secure: true, maxAgeSec: 900 });
  assert.deepEqual(HEDERA_COOKIE_PATHS, ["/api/rail/hedera", "/api/action-guard/hedera"]);
  assert.equal(cookies.length, 2);
  assert.match(cookies[0], /^qv_hedera_session=.*HttpOnly; SameSite=Strict; Path=\/api\/rail\/hedera; Max-Age=900; Secure$/);
  assert.match(cookies[1], /^qv_hedera_session=.*HttpOnly; SameSite=Strict; Path=\/api\/action-guard\/hedera; Max-Age=900; Secure$/);
  assert.equal(readCookieValue(`a=1; qv_hedera_session=${encodeURIComponent(session.token)}`, "qv_hedera_session"), session.token);
});

// ---------- account signature ----------

function personalSign(privateKey, message) {
  const sig = secp256k1.sign(personalSignHash(message), privateKey);
  const hex = sig.toCompactHex() + (27 + sig.recovery).toString(16);
  return `0x${hex}`;
}

test("a challenge signature is checked against the account key on the mirror", async () => {
  const priv = secp256k1.utils.randomPrivateKey();
  const pub = Buffer.from(secp256k1.getPublicKey(priv, true)).toString("hex");
  const message = "q-vitrn/hedera-seat-session@1\nexample";
  const signature = personalSign(priv, message);
  assert.ok(recoverSigner(message, signature));
  const mirror = (key) => async () => ({ ok: true, json: async () => ({ key }) });
  assert.equal((await verifyAccountSignature({ accountId: WRITER, message, signatureHex: signature, fetchImpl: mirror({ _type: "ECDSA_SECP256K1", key: pub }) })).ok, true);
  const otherPub = Buffer.from(secp256k1.getPublicKey(secp256k1.utils.randomPrivateKey(), true)).toString("hex");
  assert.equal((await verifyAccountSignature({ accountId: WRITER, message, signatureHex: signature, fetchImpl: mirror({ _type: "ECDSA_SECP256K1", key: otherPub }) })).ok, false);
  assert.equal((await verifyAccountSignature({ accountId: WRITER, message: `${message}!`, signatureHex: signature, fetchImpl: mirror({ _type: "ECDSA_SECP256K1", key: pub }) })).ok, false);
  assert.equal((await verifyAccountSignature({ accountId: WRITER, message, signatureHex: signature, fetchImpl: mirror({ _type: "ED25519", key: "00".repeat(32) }) })).ok, false);
  assert.equal((await verifyAccountSignature({ accountId: WRITER, message, signatureHex: "0x1234", fetchImpl: mirror(null) })).ok, false);
});

// ---------- gate ----------

test("dry runs need no session and write nothing", async () => {
  const r = await checkHederaWrite(input({ body: { digest: DIGEST, dryRun: true }, session: null }), deps());
  assert.deepEqual([r.ok, r.live], [true, false]);
});

test("a forged Origin alone cannot make a live write", async () => {
  assert.equal((await checkHederaWrite(input({ sameOrigin: false }), deps())).status, 403);
  const r = await checkHederaWrite(input({ session: null }), deps());
  assert.deepEqual([r.ok, r.status, r.code], [false, 401, "session"]);
  const expired = await checkHederaWrite(input({ session: { account: WRITER, exp: NOW - 1 } }), deps());
  assert.equal(expired.status, 401);
});

test("other chains and seats are refused on the hedera desk", async () => {
  assert.equal((await checkHederaWrite(input({ body: liveBody(0, { chain: "midnight" }) }), deps())).status, 403);
  assert.equal((await checkHederaWrite(input({ body: liveBody(0, { chain: "starknet" }) }), deps())).status, 403);
  assert.equal((await checkHederaWrite(input({ body: liveBody(0, { seat: "1" }) }), deps())).status, 403);
  assert.equal((await checkHederaWrite(input({ body: liveBody(0, { amount: 101 }) }), deps())).status, 400);
});

test("only allowed accounts write, with a fresh nonce", async () => {
  assert.equal((await checkHederaWrite(input({ session: { account: "0.0.999", exp: NOW + 1000 } }), deps())).code, "writer");
  assert.equal((await checkHederaWrite(input(), deps({ env: { HEDERA_SEAT_WRITERS: "" } }))).code, "writer");
  assert.equal((await checkHederaWrite(input({ body: liveBody(0, { nonce: "short" }) }), deps())).code, "nonce");
  const d = deps();
  const first = await checkHederaWrite(input(), d);
  assert.deepEqual([first.ok, first.live, first.account, first.nonce], [true, true, WRITER, nonce(0)]);
  const again = await checkHederaWrite(input(), d);
  assert.deepEqual([again.status, again.code], [409, "replay"]);
});

test("per-account, per-address and global caps hold", async () => {
  const d = deps();
  for (let i = 0; i < HEDERA_SEAT_LIMITS.perAccountPerHour; i += 1) assert.equal((await checkHederaWrite(input({ body: liveBody(i) }), d)).ok, true);
  assert.equal((await checkHederaWrite(input({ body: liveBody(99) }), d)).code, "quota-account");

  const d2 = deps();
  const writers = { HEDERA_SEAT_WRITERS: Array.from({ length: 20 }, (_, i) => `0.0.${100 + i}`).join(",") };
  for (let i = 0; i < HEDERA_SEAT_LIMITS.perIpPerHour; i += 1) {
    assert.equal((await checkHederaWrite(input({ body: liveBody(i), session: { account: `0.0.${100 + i}`, exp: NOW + 1000 } }), { ...d2, env: writers })).ok, true);
  }
  assert.equal((await checkHederaWrite(input({ body: liveBody(50), session: { account: "0.0.119", exp: NOW + 1000 } }), { ...d2, env: writers })).code, "quota-ip");

  const d3 = deps({ env: { HEDERA_SEAT_WRITERS: Array.from({ length: 100 }, (_, i) => `0.0.${1000 + i}`).join(",") } });
  let ok = 0;
  let last;
  for (let i = 0; i < HEDERA_SEAT_LIMITS.globalPerDay + 5; i += 1) {
    last = await checkHederaWrite(input({ body: liveBody(i), ip: `203.0.113.${i}`, session: { account: `0.0.${1000 + i}`, exp: NOW + 1000 } }), d3);
    if (last.ok) ok += 1;
  }
  assert.equal(ok, HEDERA_SEAT_LIMITS.globalPerDay);
  assert.equal(last.code, "quota-global");
});

test("strict deployments refuse live writes without a durable store, and fail closed on store errors", async () => {
  assert.equal((await checkHederaWrite(input(), deps({ production: true }))).code, "store");
  const broken = { durable: true, take: async () => { throw new Error("db down"); }, claimOnce: async () => { throw new Error("db down"); } };
  const r = await checkHederaWrite(input(), deps({ production: true, store: broken }));
  assert.deepEqual([r.status, r.code], [503, "store"]);
});

test("a low desk balance pauses live writes before a nonce is spent", async () => {
  const d = deps({ operatorBalance: async () => 1_000_000 });
  assert.equal((await checkHederaWrite(input(), d)).code, "balance");
  const ok = await checkHederaWrite(input(), { ...d, operatorBalance: async () => 5_000_000 });
  assert.equal(ok.ok, true, "the same nonce still works once the desk is funded");
  assert.equal((await checkHederaWrite(input({ body: liveBody(1) }), { ...d, operatorBalance: async () => null })).ok, true, "a silent mirror does not block");
});

// ---------- relay ----------

function transfer({ from = "0.0.5001", to = "0.0.5002", amount = 1, token = "0.0.11345194", hbar = 0, fee = 2 } = {}) {
  const tx = new sdk.TransferTransaction()
    .addTokenTransfer(token, from, -amount)
    .addTokenTransfer(token, to, amount)
    .setTransactionId(sdk.TransactionId.generate(from))
    .setNodeAccountIds([new sdk.AccountId(3)])
    .setMaxTransactionFee(new sdk.Hbar(fee));
  if (hbar) tx.addHbarTransfer(from, sdk.Hbar.fromTinybars(-hbar)).addHbarTransfer(to, sdk.Hbar.fromTinybars(hbar));
  return sdk.Transaction.fromBytes(tx.freeze().toBytes());
}

test("relay moves QVUSD only, within the fee cap", () => {
  const opts = { TransferTransaction: sdk.TransferTransaction, tokenId: "0.0.11345194", operatorId: "0.0.10015230" };
  assert.equal(relayTransferProblem(transfer(), opts), "");
  assert.match(relayTransferProblem(transfer({ hbar: 500 }), opts), /HBAR/);
  assert.match(relayTransferProblem(transfer({ fee: 3 }), opts), /fee cap/);
  assert.match(relayTransferProblem(transfer({ amount: 3 }), opts), /1 to 2/);
  assert.match(relayTransferProblem(transfer({ token: "0.0.777" }), opts), /Only QVUSD/);
  assert.match(relayTransferProblem(transfer({ from: "0.0.10015230" }), opts), /operator/);
  const topic = sdk.Transaction.fromBytes(new sdk.TopicMessageSubmitTransaction().setTopicId("0.0.1").setMessage("x").setTransactionId(sdk.TransactionId.generate("0.0.5")).setNodeAccountIds([new sdk.AccountId(3)]).freeze().toBytes());
  assert.match(relayTransferProblem(topic, opts), /token transfer/);
});

// ---------- product one-time payer store ----------

test("payer nonces are single-use, on the existing quota table with their own key prefix (PGlite)", async () => {
  const mem = memoryOnce();
  assert.equal(await mem.claimOnce("payer:a:1", 1000, NOW), true);
  assert.equal(await mem.claimOnce("payer:a:1", 1000, NOW + 1), false);
  const { db, sql } = await quotaDb();
  const once = sqlOnce(sql);
  const claims = await Promise.all(Array.from({ length: 5 }, () => once.claimOnce("payer:b:2", 1000, NOW)));
  assert.equal(claims.filter(Boolean).length, 1);
  const keys = (await db.query("select k from action_guard_rail_quota")).rows.map((row) => row.k);
  assert.deepEqual(keys, ["hedera:payer-once:payer:b:2"]);
  await db.close();
});

test("every Hedera quota-table key is under 'hedera:' and the stores never read or change other rows (PGlite)", async () => {
  assert.equal(HEDERA_KEY_PREFIX, "hedera:");
  assert.ok(PAYER_ONCE_PREFIX.startsWith("hedera:"), PAYER_ONCE_PREFIX);
  // Every statement the stores send is keyed by a single "hedera:" key (no scans, no deletes).
  const seen = [];
  const spy = { query: async (text, params = []) => { seen.push({ text, params }); return [{ k: params[0] }]; } };
  const store = sqlStore(spy);
  await store.take("acct:0.0.1", { writeCap: 6, unitCap: 20, units: 1, windowMs: 1000, now: NOW });
  await store.claimOnce("nonce:a", 1000, NOW);
  await sqlOnce(spy).claimOnce("payer:a:1", 1000, NOW);
  assert.equal(seen.length, 3);
  for (const { text, params } of seen) {
    assert.ok(String(params[0]).startsWith("hedera:"), String(params[0]));
    assert.match(text, /^\s*insert into action_guard_rail_quota as q \(k,/);
    assert.doesNotMatch(text, /\bdelete\b|\bselect\b|\btruncate\b/i);
    assert.match(text, /on conflict \(k\) do update/);
  }
  // Real table: other seats' rows (and main's shared-rail "hedera:<ip>" row) stay byte-for-byte the same.
  const { db, sql } = await quotaDb();
  const others = [["starknet:203.0.113.9", 4, 4], ["starknet:q:acct", 2, 2], ["midnight:seal:x", 1, 0], ["hedera:203.0.113.9", 5, 5]];
  for (const [k, w, u] of others) await db.query("insert into action_guard_rail_quota (k, window_start, writes, units) values ($1, to_timestamp(0), $2, $3)", [k, w, u]);
  const snap = async () => (await db.query("select k, window_start, writes, units from action_guard_rail_quota where k = any($1) order by k", [others.map((o) => o[0])])).rows;
  const before = JSON.stringify(await snap());
  const real = sqlStore(sql);
  const t = { writeCap: 6, unitCap: 20, units: 1, windowMs: 60_000, now: NOW };
  for (const key of ["acct:0.0.1", "ip:203.0.113.9", "global:day", "acct:x"]) assert.equal(await real.take(key, t), true);
  assert.equal(await real.claimOnce("nonce:203.0.113.9", 1000, NOW), true);
  assert.equal(await sqlOnce(sql).claimOnce("payer:0.0.1:1", 1000, NOW), true);
  assert.equal(JSON.stringify(await snap()), before, "no other row was read into or changed");
  const mine = (await db.query("select k from action_guard_rail_quota where k <> all($1) order by k", [others.map((o) => o[0])])).rows.map((r) => r.k);
  assert.equal(mine.length, 6);
  for (const k of mine) assert.match(k, /^hedera:(q|once|payer-once):/, k);
  await db.close();
});

// ---------- Action Guard: Hedera topic writes need the seat writer ----------

const AG = "https://qvitrn.vercel.app/api/action-guard";

function agRequest(body, url = AG) {
  return new Request(url, { method: "POST", headers: { origin: "https://qvitrn.vercel.app", "content-type": "application/json" }, body: JSON.stringify(body) });
}

function publicRepoFetch() {
  /** @type {string[]} */
  const urls = [];
  const fetchImpl = async (url) => {
    const u = String(url);
    urls.push(u);
    if (u.endsWith("/repos/ada/ledger")) return { ok: true, status: 200, text: async () => JSON.stringify({ private: false, default_branch: "main", visibility: "public" }) };
    if (u.includes("/compare/")) {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ base_commit: { sha: "a".repeat(40) }, status: "ahead", commits: [{ sha: "b".repeat(40) }], files: [{ filename: "src/receipt.ts", status: "modified", sha: "222", patch: "+export const n = 1;\n" }] }),
      };
    }
    if (u.includes("testnet.mirrornode") || u.includes("mainnet")) throw new Error(`no chain read expected: ${u}`);
    return { ok: false, status: 404, text: async () => JSON.stringify({ message: "Not Found" }) };
  };
  return { fetchImpl, urls };
}

function fakeWriter({ allow = true } = {}) {
  const calls = { authorize: 0, writes: [] };
  return {
    calls,
    writer: {
      account: WRITER,
      async authorize() {
        calls.authorize += 1;
        return allow ? { ok: true } : { ok: false, status: 429, detail: "Hedera seat quota reached. Nothing was submitted." };
      },
      async writeTopic(note) {
        calls.writes.push(note);
        return { sequence: "42", tx: "0.0.10015230@1800000000.000000001" };
      },
    },
  };
}

test("shared /api/action-guard refuses approve-report even when the body says seat hedera", async () => {
  for (const seat of ["hedera", "3", ""]) {
    const response = await handleActionGuard(agRequest({ op: "approve-report", seat, chain: seat, model: "classic", owner: "ada", repo: "ledger" }));
    assert.equal(response.status, 403, `seat ${seat || "(none)"}`);
    assert.match((await response.json()).detail, /Person 3 desk route/);
  }
});

test("shared /api/action-guard refuses anchor-evidence before any GitHub call", async () => {
  const { fetchImpl, urls } = publicRepoFetch();
  const response = await handleActionGuard(agRequest({ op: "anchor-evidence", seat: "hedera", owner: "ada", repo: "ledger" }), { fetch: fetchImpl });
  assert.equal(response.status, 403);
  assert.deepEqual(urls, []);
});

test("shared /api/action-guard anchor-public with the seat omitted writes nothing", async () => {
  const { fetchImpl } = publicRepoFetch();
  const response = await handleActionGuard(agRequest({ op: "anchor-public", owner: "ada", repo: "ledger", base: "main", head: "feature" }), { fetch: fetchImpl });
  const body = await response.json();
  assert.equal(response.status, 403, JSON.stringify(body).slice(0, 300));
  assert.match(body.detail, /Person 3 desk route/);
});

test("with the Hedera seat writer, anchor-public is gated, then written once by the seat signer", async () => {
  // No database in tests: skip db.ts's eager PGLite boot so the archive index simply reports "not stored".
  globalThis.__pgBootstrapPromise__ ??= Promise.resolve();
  const refused = fakeWriter({ allow: false });
  const { fetchImpl } = publicRepoFetch();
  const r1 = await handleActionGuard(agRequest({ op: "anchor-public", seat: "hedera", owner: "ada", repo: "ledger", base: "main", head: "feature" }), { fetch: fetchImpl, hedera: refused.writer });
  assert.equal(r1.status, 429);
  assert.deepEqual([refused.calls.authorize, refused.calls.writes.length], [1, 0]);

  const ok = fakeWriter();
  const r2 = await handleActionGuard(agRequest({ op: "anchor-public", seat: "hedera", owner: "ada", repo: "ledger", base: "main", head: "feature" }), { fetch: publicRepoFetch().fetchImpl, hedera: ok.writer });
  const body = await r2.json();
  assert.equal(r2.status, 200, JSON.stringify(body).slice(0, 300));
  assert.equal(ok.calls.writes.length, 1);
  assert.equal(ok.calls.writes[0].chain, "hedera");
  assert.equal(body.anchor.sequence, "42");
});

test("the Hedera Action Guard route derives the seat on the server and carries its own gate", () => {
  const text = fs.readFileSync(path.join(seatDir, "action-guard.server.ts"), "utf8");
  assert.match(text, /seat: HEDERA_CHAIN, chain: HEDERA_CHAIN/);
  assert.match(text, /hederaSessionFrom\(request\)/);
  assert.match(text, /checkHederaWrite\(/);
  assert.match(text, /submitSeatTopicMessage/);
  assert.match(text, /handleActionGuard\(inner, \{ hedera: writer \}\)/);
  const http = fs.readFileSync(path.join(src, "lib", "actionguard", "http.mjs"), "utf8");
  assert.doesNotMatch(http, /onboard\.server|anchorTopic|operator-signer|HEDERA_OPERATOR_KEY|limit\.server/, "the shared Action Guard signs nothing itself");
});
