import { test } from "node:test";
import assert from "node:assert/strict";

process.env.HEDERA_OPERATOR_KEY = "11".repeat(32);
const { checkNonce, issueNonce, rateLimit, clientIp } = await import("./rate-limit.server.ts");

test("a desk nonce is good once, for one subject", async () => {
  const n = issueNonce("segwit", "0.0.1\nabc");
  assert.ok(n);
  assert.equal((await checkNonce("segwit", "0.0.2\nabc", n!)).ok, false);
  assert.equal((await checkNonce("segwit", "0.0.1\nabc", n!)).ok, true);
  assert.equal((await checkNonce("segwit", "0.0.1\nabc", n!)).ok, false);
});

test("an expired or forged nonce is refused", async () => {
  const n = issueNonce("segwit", "s", -1000)!;
  assert.equal((await checkNonce("segwit", "s", n)).ok, false);
  const [exp, rand] = issueNonce("segwit", "s")!.split(".");
  assert.equal((await checkNonce("segwit", "s", `${exp}.${rand}.${"0".repeat(48)}`)).ok, false);
});

test("the per-IP window stops the fourth write", async () => {
  for (let i = 0; i < 3; i += 1) assert.equal((await rateLimit("t", "1.2.3.4", 3, 60000)).ok, true);
  assert.equal((await rateLimit("t", "1.2.3.4", 3, 60000)).ok, false);
  assert.equal((await rateLimit("t", "5.6.7.8", 3, 60000)).ok, true);
});

test("client ip takes the first forwarded hop", () => {
  const r = new Request("https://x/", { headers: { "x-forwarded-for": "9.9.9.9, 10.0.0.1" } });
  assert.equal(clientIp(r), "9.9.9.9");
});
