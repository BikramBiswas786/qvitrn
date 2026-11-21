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
import {
  DEFAULT_RAIL_WRITERS,
  HEDERA_BACKUP_DESK_ID,
  HEDERA_OPERATOR_ID,
  HEDERA_RAIL_LIMITS,
  isTrustedTopicWriter,
  messagePayer,
  railWriters,
  trustedTopicWriters,
} from "./hedera/config.mjs";
import { memoryStore, sqlStore } from "./hedera/store.mjs";
import { issueChallenge, issueSession, openChallenge, openSession, readCookieValue, sessionCookie, sessionKey } from "./hedera/session.mjs";
import { personalSignHash, recoverSigner, verifyAccountSignature } from "./hedera/account-sig.mjs";
import { checkHederaWrite } from "./hedera/gate.mjs";
import { relayTransferProblem } from "../../qvitrn/relay-check.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const src = path.join(here, "..", "..", "..");
const NOW = 1_800_000_000_000;
const WRITER = DEFAULT_RAIL_WRITERS[0];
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

// ---------- boundary ----------

const FORBIDDEN = [/seats\/midnight/, /seats\/starknet/, /lib\/midnight/, /lib\/starknet/, /@starknet-io/, /preview-transfer/, /MIDNIGHT_SEED/, /STARKNET_PRIVATE_KEY/, /anchorMidnight/, /anchorStarknet/];

test("hedera seat module and its routes import no Midnight or Starknet code", () => {
  const files = [
    ...fs.readdirSync(path.join(here, "hedera")).map((name) => path.join(here, "hedera", name)),
    path.join(src, "routes", "api", "rail.hedera.ts"),
    path.join(src, "routes", "api", "rail.hedera.session.ts"),
    path.join(src, "lib", "qvitrn", "relay-check.mjs"),
  ];
  const hits = [];
  for (const file of files) {
    const text = fs.readFileSync(file, "utf8");
    for (const pattern of FORBIDDEN) if (pattern.test(text)) hits.push(`${path.relative(src, file)} ~ ${pattern}`);
  }
  assert.deepEqual(hits, []);
});

test("the shared /api/rail index imports no Hedera signer", () => {
  const rail = fs.readFileSync(path.join(src, "routes", "api", "rail.ts"), "utf8");
  assert.doesNotMatch(rail, /anchorHedera|seats\/hedera|operator-signer/);
  const route = fs.readFileSync(path.join(src, "routes", "api", "rail.hedera.ts"), "utf8");
  assert.match(route, /handleHederaRail/);
});

test("hedera live writes do not accept the shared /api/rail/session cookie", () => {
  const runtime = fs.readFileSync(path.join(here, "hedera", "runtime.server.ts"), "utf8");
  assert.match(runtime, /HEDERA_SESSION_COOKIE/);
  assert.doesNotMatch(runtime, /railSessionCookie|ag_rail_/);
  assert.doesNotMatch(fs.readFileSync(path.join(here, "hedera", "gate.mjs"), "utf8"), /limit\.server|consumeRailQuota/);
});

test("hedera code is testnet only", () => {
  for (const name of fs.readdirSync(path.join(here, "hedera"))) {
    const text = fs.readFileSync(path.join(here, "hedera", name), "utf8");
    assert.doesNotMatch(text, /forMainnet|mainnet-public|mainnet\.mirrornode/i, name);
  }
});

// ---------- writers ----------

test("only desk accounts are trusted topic writers by default", () => {
  assert.deepEqual(trustedTopicWriters({}), [HEDERA_OPERATOR_ID, HEDERA_BACKUP_DESK_ID]);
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
  assert.deepEqual(railWriters({}), [...DEFAULT_RAIL_WRITERS]);
  assert.deepEqual(railWriters({ HEDERA_RAIL_WRITERS: "" }), []);
  assert.deepEqual(railWriters({ HEDERA_RAIL_WRITERS: "0.0.7, bad, 0.0.8" }), ["0.0.7", "0.0.8"]);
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

test("postgres store is atomic under parallel requests (PGlite)", async () => {
  const db = new PGlite();
  const sql = { query: async (text, params = []) => (await db.query(text, params)).rows };
  const store = sqlStore(sql);
  const t = { writeCap: 6, unitCap: 20, units: 1, windowMs: 60_000, now: NOW };
  const results = await Promise.all(Array.from({ length: 15 }, () => store.take("acct:x", t)));
  assert.equal(results.filter(Boolean).length, 6);
  assert.equal(await store.take("acct:x", { ...t, now: NOW + 60_000 }), true, "a new window starts over");
  assert.equal(await store.take("units", { ...t, units: 21 }), false);
  const claims = await Promise.all(Array.from({ length: 5 }, () => store.claimOnce("nonce:z", 1000, NOW)));
  assert.equal(claims.filter(Boolean).length, 1);
  assert.equal(await store.claimOnce("nonce:z", 1000, NOW + 1001), true, "an expired key can be claimed again");
  await db.close();
});

// ---------- session ----------

test("challenge and session tokens are bound, signed and expire", () => {
  const key = sessionKey({ HEDERA_RAIL_SESSION_KEY: "k1" }, true);
  const other = sessionKey({ HEDERA_RAIL_SESSION_KEY: "k2" }, true);
  assert.equal(sessionKey({}, true), null, "production without a key refuses");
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
  const cookie = sessionCookie(session.token, { secure: true, maxAgeSec: 900 });
  assert.match(cookie, /^hd_rail_session=.*HttpOnly; SameSite=Strict; Path=\/api\/rail; Max-Age=900; Secure$/);
  assert.equal(readCookieValue(`a=1; hd_rail_session=${encodeURIComponent(session.token)}`, "hd_rail_session"), session.token);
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
  const message = "q-vitrn/hedera-rail-session@1\nexample";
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
  assert.equal((await checkHederaWrite(input(), deps({ env: { HEDERA_RAIL_WRITERS: "" } }))).code, "writer");
  assert.equal((await checkHederaWrite(input({ body: liveBody(0, { nonce: "short" }) }), deps())).code, "nonce");
  const d = deps();
  const first = await checkHederaWrite(input(), d);
  assert.deepEqual([first.ok, first.live, first.account, first.nonce], [true, true, WRITER, nonce(0)]);
  const again = await checkHederaWrite(input(), d);
  assert.deepEqual([again.status, again.code], [409, "replay"]);
});

test("per-account, per-address and global caps hold", async () => {
  const d = deps();
  for (let i = 0; i < HEDERA_RAIL_LIMITS.perAccountPerHour; i += 1) assert.equal((await checkHederaWrite(input({ body: liveBody(i) }), d)).ok, true);
  assert.equal((await checkHederaWrite(input({ body: liveBody(99) }), d)).code, "quota-account");

  const d2 = deps();
  const writers = { HEDERA_RAIL_WRITERS: Array.from({ length: 20 }, (_, i) => `0.0.${100 + i}`).join(",") };
  for (let i = 0; i < HEDERA_RAIL_LIMITS.perIpPerHour; i += 1) {
    assert.equal((await checkHederaWrite(input({ body: liveBody(i), session: { account: `0.0.${100 + i}`, exp: NOW + 1000 } }), { ...d2, env: writers })).ok, true);
  }
  assert.equal((await checkHederaWrite(input({ body: liveBody(50), session: { account: "0.0.119", exp: NOW + 1000 } }), { ...d2, env: writers })).code, "quota-ip");

  const d3 = deps({ env: { HEDERA_RAIL_WRITERS: Array.from({ length: 100 }, (_, i) => `0.0.${1000 + i}`).join(",") } });
  let ok = 0;
  let last;
  for (let i = 0; i < HEDERA_RAIL_LIMITS.globalPerDay + 5; i += 1) {
    last = await checkHederaWrite(input({ body: liveBody(i), ip: `203.0.113.${i}`, session: { account: `0.0.${1000 + i}`, exp: NOW + 1000 } }), d3);
    if (last.ok) ok += 1;
  }
  assert.equal(ok, HEDERA_RAIL_LIMITS.globalPerDay);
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

test("the bridge leg nonce key is used once", async () => {
  const d = deps();
  const a = await checkHederaWrite(input({ body: { chain: "hedera", seat: "3", amount: 1, confirm: "testnet-move" }, nonceKey: "bridge:abc12345:lock" }), d);
  assert.equal(a.ok, true);
  const b = await checkHederaWrite(input({ body: { chain: "hedera", seat: "3", amount: 1, confirm: "testnet-move" }, nonceKey: "bridge:abc12345:lock" }), d);
  assert.equal(b.code, "replay");
  const c = await checkHederaWrite(input({ session: null, body: { chain: "hedera", amount: 1, confirm: "testnet-move" }, nonceKey: "bridge:zzz99999:lock" }), d);
  assert.equal(c.code, "session", "an anonymous bridge call cannot write the Hedera leg");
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
