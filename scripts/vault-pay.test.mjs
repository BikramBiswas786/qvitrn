import assert from "node:assert/strict";
import test from "node:test";
import { findVaultPayment, hederaAtId } from "../src/lib/qvitrn/vault-pay.mjs";

const PAYER = "0.0.11402020";
const OPERATOR = "0.0.10015230";
const USER_EVM = "0xdf59011ba4f054458e85e5ab651167723806baf6";
const RELAY = "0x0000000000000000000000000000000000adfb24";
const HASH = "0x" + "ab".repeat(32);
const LIVE_HASH = "0x6915ac741cd4551bde2e4297a1eca8fd29ac6be0948c77b804b66be0a24bf8a8";

function fakeMirror(routes) {
  return async (path) => {
    if (routes[path]) return routes[path];
    const key = Object.keys(routes).find((item) => path.startsWith(item));
    return key ? routes[key] : null;
  };
}

test("hedera transaction ids normalize to the @ form", () => {
  assert.equal(hederaAtId("0.0.7314364-1794346957-858491076"), "0.0.7314364@1794346957.858491076");
});

test("a relay-submitted ethereum transfer counts when the user account paid 1 HBAR", async () => {
  const mirror = fakeMirror({
    ["/contracts/results/" + HASH]: {
      to: "0x620b69e63699edf397146d1306e38fc9f289f981",
      from: RELAY,
      amount: 100_000_000,
      timestamp: "1794346964.316398103",
    },
    "/transactions?timestamp=": {
      transactions: [
        {
          name: "ETHEREUMTRANSACTION",
          result: "SUCCESS",
          transaction_id: "0.0.7314364-1794346957-858491076",
          transfers: [
            { account: "0.0.802", amount: 2_709_000 },
            { account: OPERATOR, amount: 100_000_000 },
            { account: PAYER, amount: -102_709_000 },
          ],
        },
      ],
    },
  });
  const found = await findVaultPayment({
    payer: PAYER,
    evm: USER_EVM,
    payHash: HASH,
    mirror,
  });
  assert.equal(found.ok, true);
  assert.equal(found.payTx, "0.0.7314364@1794346957.858491076");
  assert.equal(found.via, "hash");
});

test("the same hash is refused when this account did not pay", async () => {
  const mirror = fakeMirror({
    ["/contracts/results/" + HASH]: {
      to: "0x620b69e63699edf397146d1306e38fc9f289f981",
      from: RELAY,
      amount: 100_000_000,
      timestamp: "1794346964.316398103",
    },
    "/transactions?timestamp=": {
      transactions: [
        {
          name: "ETHEREUMTRANSACTION",
          result: "SUCCESS",
          transaction_id: "0.0.7314364-1794346957-858491076",
          transfers: [
            { account: OPERATOR, amount: 100_000_000 },
            { account: "0.0.9", amount: -100_000_000 },
          ],
        },
      ],
    },
  });
  const found = await findVaultPayment({ payer: PAYER, evm: USER_EVM, payHash: HASH, mirror });
  assert.equal(found.ok, false);
  assert.equal(found.retry, false);
});

test("a missing hash is retryable until fallback is allowed", async () => {
  const mirror = fakeMirror({});
  const waiting = await findVaultPayment({ payer: PAYER, evm: USER_EVM, payHash: "0x" + "11".repeat(32), mirror });
  assert.equal(waiting.ok, false);
  assert.equal(waiting.retry, true);
  const fallback = await findVaultPayment({
    payer: PAYER,
    evm: USER_EVM,
    payHash: "0x" + "11".repeat(32),
    allowFallback: true,
    windowSec: 3600,
    nowSec: 1794347000,
    mirror: fakeMirror({
      "/transactions?account.id=": {
        transactions: [
          {
            name: "ETHEREUMTRANSACTION",
            result: "SUCCESS",
            consensus_timestamp: "1794346964.316398103",
            transaction_id: "0.0.7314364-1794346957-858491076",
            transfers: [
              { account: OPERATOR, amount: 100_000_000 },
              { account: PAYER, amount: -102_709_000 },
            ],
          },
        ],
      },
    }),
  });
  assert.equal(fallback.ok, true);
  assert.equal(fallback.via, "fallback");
});

test("a swap to another contract is not a vault payment", async () => {
  const mirror = fakeMirror({
    "/transactions?account.id=": {
      transactions: [
        {
          name: "ETHEREUMTRANSACTION",
          result: "SUCCESS",
          consensus_timestamp: "1794347261.000000000",
          transaction_id: "0.0.7314364-1794347258-233841921",
          transfers: [
            { account: "0.0.11389755", amount: 100_000_000 },
            { account: PAYER, amount: -108_264_256 },
          ],
        },
      ],
    },
  });
  const found = await findVaultPayment({
    payer: PAYER,
    payHash: "account",
    allowFallback: true,
    windowSec: 48 * 3600,
    nowSec: 1794348000,
    mirror,
  });
  assert.equal(found.ok, false);
});

test("an already used payment is not spent twice", async () => {
  const mirror = fakeMirror({
    ["/contracts/results/" + HASH]: {
      to: "0x620b69e63699edf397146d1306e38fc9f289f981",
      from: RELAY,
      amount: 100_000_000,
      timestamp: "1.0",
    },
    "/transactions?timestamp=": {
      transactions: [
        {
          name: "ETHEREUMTRANSACTION",
          result: "SUCCESS",
          transaction_id: "0.0.1-1-1",
          transfers: [
            { account: OPERATOR, amount: 100_000_000 },
            { account: PAYER, amount: -100_000_000 },
          ],
        },
      ],
    },
  });
  const found = await findVaultPayment({
    payer: PAYER,
    evm: USER_EVM,
    payHash: HASH,
    mirror,
    isUsed: async () => "0.0.42",
  });
  assert.equal(found.ok, false);
  assert.equal(found.file, "0.0.42");
});

test("fallback ignores a 1 HBAR payment from before this attempt", async () => {
  const mirror = fakeMirror({
    "/transactions?account.id=": {
      transactions: [
        {
          name: "ETHEREUMTRANSACTION",
          result: "SUCCESS",
          consensus_timestamp: "1794346000.000000000",
          transaction_id: "0.0.7314364-1794346000-000000001",
          transfers: [
            { account: OPERATOR, amount: 100_000_000 },
            { account: PAYER, amount: -100_000_000 },
          ],
        },
      ],
    },
  });
  const found = await findVaultPayment({
    payer: PAYER,
    evm: USER_EVM,
    payHash: "0x" + "22".repeat(32),
    allowFallback: true,
    windowSec: 7200,
    notBefore: 1794346800,
    nowSec: 1794347000,
    mirror,
  });
  assert.equal(found.ok, false);
  assert.equal(found.retry, true);
});

test("the community payment 0x6915ac74… is a 1 HBAR store from 0.0.11402020", async () => {
  const mirror = async (path) => {
    const res = await fetch(`https://testnet.mirrornode.hedera.com/api/v1${path}`, { signal: AbortSignal.timeout(20_000) });
    if (res.status === 404) return null;
    if (!res.ok) return { __error: res.status };
    return res.json();
  };
  const found = await findVaultPayment({
    payer: PAYER,
    evm: USER_EVM,
    payHash: LIVE_HASH,
    mirror,
    isUsed: async () => null,
  });
  assert.equal(found.ok, true, found.detail);
  assert.equal(found.via, "hash");
  assert.equal(found.payTx, "0.0.7314364@1794346957.858491076");
  const row = await mirror(`/contracts/results/${LIVE_HASH}`);
  assert.notEqual(String(row.from).toLowerCase(), USER_EVM);
  assert.equal(String(row.to).toLowerCase(), "0x620b69e63699edf397146d1306e38fc9f289f981");
});
