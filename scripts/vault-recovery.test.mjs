import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { findVaultPayment, scanVaultNotes } from "../src/lib/qvitrn/vault-pay.mjs";

const PAYER = "0.0.11402020";
const OPERATOR = "0.0.10015230";
const HASH = "0x" + "cd".repeat(32);
const PAY_TX = "0.0.7314364-1794346957-858491076";

function mirrorOf(routes) {
  return async (path) => {
    if (routes[path]) return routes[path];
    const key = Object.keys(routes).find((item) => path.startsWith(item));
    return key ? routes[key] : null;
  };
}

const paid = {
  ["/contracts/results/" + HASH]: {
    to: "0x620b69e63699edf397146d1306e38fc9f289f981",
    from: "0x0000000000000000000000000000000000adfb24",
    amount: 100_000_000,
    timestamp: "1794346964.316398103",
  },
  "/transactions?timestamp=": {
    transactions: [
      {
        name: "ETHEREUMTRANSACTION",
        result: "SUCCESS",
        transaction_id: PAY_TX,
        transfers: [
          { account: OPERATOR, amount: 100_000_000 },
          { account: PAYER, amount: -102_709_000 },
        ],
      },
    ],
  },
};

test("payment accepted, mirror delayed: retry, do not pay again", async () => {
  const found = await findVaultPayment({
    payer: PAYER,
    payHash: HASH,
    mirror: mirrorOf({}),
  });
  assert.equal(found.ok, false);
  assert.equal(found.retry, true);
  assert.match(found.detail, /Do not pay again/);
});

test("mirror error after a known hash: retry, do not pay again", async () => {
  const found = await findVaultPayment({
    payer: PAYER,
    payHash: HASH,
    mirror: async () => ({ __error: 503 }),
  });
  assert.equal(found.ok, false);
  assert.equal(found.retry, true);
  assert.match(found.detail, /Do not pay again/);
});

test("payment accepted and unused: one store is allowed", async () => {
  const found = await findVaultPayment({
    payer: PAYER,
    payHash: HASH,
    mirror: mirrorOf(paid),
    isUsed: async () => null,
  });
  assert.equal(found.ok, true);
  assert.equal(found.payTx, "0.0.7314364@1794346957.858491076");
});

test("file created, finish retried: the same payment is refused", async () => {
  const found = await findVaultPayment({
    payer: PAYER,
    payHash: HASH,
    mirror: mirrorOf(paid),
    isUsed: async () => "0.0.11409903",
  });
  assert.equal(found.ok, false);
  assert.equal(found.retry, false);
  assert.match(found.detail, /already stored file 0.0.11409903/);
});

test("append interrupted: the ledger tells the caller the current size", () => {
  const source = readFileSync(new URL("../src/lib/qvitrn/vault-ledger.mjs", import.meta.url), "utf8");
  assert.match(source, /File is at byte \$\{size\}\. Send that offset next\./);
  assert.match(source, /if \(size !== offset\)/);
  assert.match(source, /appendDecision\(/);
});

test("key-clear failure still returns the file", () => {
  const source = readFileSync(new URL("../src/lib/qvitrn/vault-ledger.mjs", import.meta.url), "utf8");
  assert.match(source, /freezeOutcome\(/);
  assert.match(source, /return \{ ok: true, fileId, frozen/);
  assert.match(source, /frozen: false, freezeDetail/);
});

test("a vault note older than one mirror page still blocks that payment", async () => {
  const pay = "0.0.11396212@1794318978.049200396";
  const note = Buffer.from(JSON.stringify({ v: "q-vitrn/vault@2", file: "0.0.11396236", pay })).toString("base64");
  let calls = 0;
  const mirror = async () => {
    calls += 1;
    if (calls === 1) {
      return { messages: [{ message: Buffer.from("not-json").toString("base64") }], links: { next: "/api/v1/topics/0.0.11345042/messages?page=2" } };
    }
    return { messages: [{ message: note }], links: { next: null } };
  };
  const file = await scanVaultNotes(mirror, "0.0.11345042", [pay]);
  assert.equal(file, "0.0.11396236");
  assert.equal(calls, 2);
  const cached = await scanVaultNotes(mirror, "0.0.11345042", [pay], { cache: new Map([[pay, "0.0.11396236"]]) });
  assert.equal(cached, "0.0.11396236");
  assert.equal(calls, 2);
});

test("a mirror failure while reading notes does not open a second file", async () => {
  const pay = "0.0.11402020@1794346957.858491076";
  const found = await findVaultPayment({
    payer: PAYER,
    payHash: pay,
    mirror: async () => ({
      transactions: [
        {
          result: "SUCCESS",
          transaction_id: "0.0.11402020-1794346957-858491076",
          transfers: [
            { account: PAYER, amount: -102_709_000 },
            { account: OPERATOR, amount: 100_000_000 },
          ],
        },
      ],
    }),
    isUsed: async () => {
      const err = new Error("mirror");
      err.mirrorUnread = true;
      throw err;
    },
  });
  assert.equal(found.ok, false);
  assert.equal(found.retry, true);
  assert.match(found.detail, /Do not pay again/);
});
