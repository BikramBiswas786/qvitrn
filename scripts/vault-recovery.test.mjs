import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { findVaultPayment } from "../src/lib/qvitrn/vault-pay.mjs";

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
});

test("key-clear failure still returns the file", () => {
  const source = readFileSync(new URL("../src/lib/qvitrn/vault-ledger.mjs", import.meta.url), "utf8");
  assert.match(source, /frozen = receipt\.status\.toString\(\) === "SUCCESS"/);
  assert.match(source, /return \{ ok: true, fileId, frozen/);
});
