import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import {
  HUB_CAPS,
  HUB_LIMITS,
  capText,
  capCount,
  checkEnvelope,
  hubClientIp,
  isHubJob,
  memoryHubIpLimiter,
  sharedPayeeCapDetail,
  sqlHubIpLimiter,
  takeHubWrite,
} from "./limits.mjs";

const OPERATOR = "0.0.10015230";
const HOUR = 60 * 60 * 1000;

test("a per-IP limit stops one address and leaves every other address alone", async () => {
  const limiter = memoryHubIpLimiter();
  const now = 1_000_000;
  for (let i = 0; i < HUB_LIMITS.perIpPerHour; i += 1) {
    assert.equal((await takeHubWrite(limiter, "203.0.113.1", now + i)).ok, true);
  }
  const blocked = await takeHubWrite(limiter, "203.0.113.1", now + 10);
  assert.equal(blocked.ok, false);
  assert.match(blocked.detail, /Other visitors are not affected/);
  assert.equal((await takeHubWrite(limiter, "203.0.113.2", now + 11)).ok, true);
});

test("one IP can take only its share of the shared 20-an-hour payee cap", () => {
  const source = readFileSync(new URL("../qvitrn/ledger.server.ts", import.meta.url), "utf8");
  const shared = Number(source.match(/perAccountPerHour:\s*(\d+)/)?.[1]);
  assert.ok(shared >= 1);
  // Several addresses are needed to use the whole shared allowance: one address never can.
  assert.ok(HUB_LIMITS.perIpPerHour < shared, "the per-IP cap must be below the shared cap");
  assert.ok(Math.ceil(shared / HUB_LIMITS.perIpPerHour) >= 3, "at least three addresses are needed to exhaust the shared cap");
});

test("the window rolls over after an hour", async () => {
  const limiter = memoryHubIpLimiter();
  const now = 5_000_000;
  for (let i = 0; i < HUB_LIMITS.perIpPerHour; i += 1) await takeHubWrite(limiter, "198.51.100.7", now);
  assert.equal((await takeHubWrite(limiter, "198.51.100.7", now + 1000)).ok, false);
  assert.equal((await takeHubWrite(limiter, "198.51.100.7", now + HOUR + 1)).ok, true);
});

test("the instance-only limiter says so, and says it resets on a cold start", async () => {
  const limiter = memoryHubIpLimiter();
  const first = await takeHubWrite(limiter, "192.0.2.9", 10);
  assert.equal(first.persistent, false);
  for (let i = 0; i < HUB_LIMITS.perIpPerHour; i += 1) await takeHubWrite(limiter, "192.0.2.9", 10);
  const blocked = await takeHubWrite(limiter, "192.0.2.9", 11);
  assert.match(blocked.detail, /this server instance only/i);
  assert.match(blocked.detail, /resets when the instance restarts/i);
});

test("the Postgres limiter is atomic, durable per key, and does not count refused tries", async () => {
  const db = new PGlite();
  await db.exec(readFileSync(new URL("../../../migrations/0005_action_guard_rail_quota.sql", import.meta.url), "utf8"));
  const sql = { query: async (/** @type {string} */ text, /** @type {unknown[]} */ params) => (await db.query(text, params)).rows };
  const limiter = sqlHubIpLimiter(sql);
  const now = Date.parse("2026-11-28T10:00:00Z");
  const results = await Promise.all(Array.from({ length: HUB_LIMITS.perIpPerHour + 4 }, () => takeHubWrite(limiter, "203.0.113.50", now)));
  assert.equal(results.filter((r) => r.ok).length, HUB_LIMITS.perIpPerHour, "exactly the cap is allowed, even when requests race");
  const blocked = /** @type {NonNullable<typeof results[number]>} */ (results.find((r) => !r.ok));
  assert.equal(blocked.persistent, true);
  assert.doesNotMatch(blocked.detail, /instance only/i);
  assert.equal((await takeHubWrite(limiter, "203.0.113.51", now)).ok, true);
  const row = await db.query("select writes from action_guard_rail_quota where k like $1", ["hedera:hub-write:203.0.113.50"]);
  assert.equal(row.rows[0].writes, HUB_LIMITS.perIpPerHour, "refused tries are not counted");
  assert.equal((await takeHubWrite(limiter, "203.0.113.50", now + HOUR + 1)).ok, true);
  // Keys never touch the other seats' rows.
  const others = await db.query("select count(*)::int as n from action_guard_rail_quota where k not like 'hedera:hub-write:%'");
  assert.equal(others.rows[0].n, 0);
});

test("only hub jobs paid by the shared operator account are limited", () => {
  const job = (/** @type {string} */ tool, /** @type {string} */ payee) => ({ tool, payeeAccountId: payee });
  assert.equal(isHubJob(job("room_release", OPERATOR), OPERATOR), true);
  assert.equal(isHubJob(job("file_proof", OPERATOR), OPERATOR), true);
  assert.equal(isHubJob(job("algorithm_inventory", OPERATOR), OPERATOR), true);
  assert.equal(isHubJob(job("document_stamp", "0.0.12345"), OPERATOR), false);
  assert.equal(isHubJob(job("room_release", "0.0.12345"), OPERATOR), false);
  assert.equal(isHubJob(null, OPERATOR), false);
});

test("the client address comes from the platform header first, never a client-set one", () => {
  const req = (/** @type {Record<string, string>} */ headers) => ({ headers: new Headers(headers) });
  assert.equal(hubClientIp(req({ "x-vercel-forwarded-for": "198.51.100.4", "x-forwarded-for": "6.6.6.6" })), "198.51.100.4");
  assert.equal(hubClientIp(req({ "x-real-ip": "198.51.100.5" })), "198.51.100.5");
  assert.equal(hubClientIp(req({})), "unknown");
});

test("the shared-cap message no longer says 'your account' for the shared operator account", () => {
  const text = sharedPayeeCapDetail(20, 12);
  assert.match(text, /shared/i);
  assert.match(text, /20/);
  assert.match(text, /12 min/);
  assert.doesNotMatch(text, /Your account/);
  const ledger = readFileSync(new URL("../qvitrn/ledger.server.ts", import.meta.url), "utf8");
  assert.match(ledger, /sharedPayeeCapDetail\(/);
});

test("text and size caps", () => {
  assert.equal(capText("x".repeat(HUB_CAPS.claimChars + 50), HUB_CAPS.claimChars).length, HUB_CAPS.claimChars);
  assert.equal(capText("  hi  ", 10), "hi");
  assert.equal(capText(undefined, 10), "");
  assert.ok(HUB_CAPS.fileBytes > 0 && HUB_CAPS.holders >= 2);
  assert.equal(capCount(120, 160), "120 of 160");
  assert.equal(capCount(0, 60), "0 of 60");
});

test("the server refuses oversized envelopes before doing any work", () => {
  const ok = { job: {}, publicKeyHex: "ab".repeat(1952), signatureHex: "cd".repeat(3309) };
  assert.equal(checkEnvelope(ok), null);
  assert.match(String(checkEnvelope({ ...ok, publicKeyHex: "a".repeat(HUB_CAPS.hexChars + 1) })), /too long/i);
  assert.match(String(checkEnvelope({ ...ok, signatureHex: "a".repeat(HUB_CAPS.hexChars + 1) })), /too long/i);
  assert.match(String(checkEnvelope({ ...ok, payerSignatureHex: "a".repeat(HUB_CAPS.payerHexChars + 1) })), /too long/i);
  assert.match(String(checkEnvelope({ ...ok, job: { purpose: "x".repeat(HUB_CAPS.jsonChars) } })), /too long/i);
});

test("every hub desk caps what it accepts", () => {
  const read = (/** @type {string} */ p) => readFileSync(new URL(p, import.meta.url), "utf8");
  assert.match(read("../../routes/hub.counsel.tsx"), /maxLength=\{HUB_CAPS\.claimChars\}/);
  assert.match(read("../../routes/hub.counsel.tsx"), /HUB_CAPS\.fileBytes/);
  assert.match(read("../../routes/hub.room.tsx"), /maxLength=\{HUB_CAPS\.nameChars\}/);
  assert.match(read("../../routes/hub.room.tsx"), /HUB_CAPS\.fileBytes/);
  assert.match(read("../qvitrn/fns.ts"), /checkEnvelope\(/);
  assert.match(read("../qvitrn/fns.ts"), /guardHubWrite\(/);
});

test("the claim and name fields have a visible N-of-max counter tied with aria-describedby", () => {
  const read = (/** @type {string} */ p) => readFileSync(new URL(p, import.meta.url), "utf8");
  const counsel = read("../../routes/hub.counsel.tsx");
  assert.match(counsel, /aria-describedby="[^"]*\bcounsel-claim-count\b[^"]*"/);
  assert.match(counsel, /id="counsel-claim-count"/);
  assert.match(counsel, /capCount\(\s*claim\.length,\s*HUB_CAPS\.claimChars\s*\)/);
  const room = read("../../routes/hub.room.tsx");
  assert.match(room, /aria-describedby="room-name-count"/);
  assert.match(room, /id="room-name-count"/);
  assert.match(room, /capCount\(\s*room\.length,\s*HUB_CAPS\.nameChars\s*\)/);
  assert.match(room, /aria-describedby="[^"]*\broom-key-holder-count\b[^"]*"/);
  assert.match(room, /id="room-key-holder-count"/);
  assert.match(room, /capCount\(\s*name\.length,\s*HUB_CAPS\.nameChars\s*\)/);
});

test("desk notes are a live region, and the holder cap does not say releasers", () => {
  const read = (/** @type {string} */ p) => readFileSync(new URL(p, import.meta.url), "utf8");
  const counsel = read("../../routes/hub.counsel.tsx");
  const room = read("../../routes/hub.room.tsx");
  assert.match(counsel, /role="status"/);
  assert.match(room, /role="status"/);
  assert.match(room, /You can add up to \$\{HUB_CAPS\.holders\} names\./);
  const capLines = room.split("\n").filter((line) => line.includes("HUB_CAPS.holders") && line.includes("setNote"));
  assert.equal(capLines.length, 1);
  assert.doesNotMatch(capLines[0], /releaser/i);
});

test("the releaser name field has a visible label", () => {
  const src = readFileSync(new URL("../../routes/hub.room.tsx", import.meta.url), "utf8");
  assert.match(src, /<label htmlFor="room-key-holder"[^>]*>\s*\{DESK2_COPY.nameLabel\}\s*<\/label>/);
});
