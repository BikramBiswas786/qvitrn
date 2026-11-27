import assert from "node:assert/strict";
import test from "node:test";
import { payFromWallet } from "./wallet-pay.mjs";

const PAYER = "mn_addr_preview1payer";
const OTHER = "mn_addr_preview1other";

test("a wallet payment uses an unshielded 1 tNIGHT output and the indexer hash, not the submit result", async () => {
  const calls = [];
  let polls = 0;
  const api = {
    makeTransfer(outputs, options) {
      calls.push({ outputs, options });
      return Promise.resolve({ tx: "sealed-tx" });
    },
    submitTransaction(tx) {
      calls.push({ submit: tx });
      return Promise.resolve();
    },
  };
  const result = await payFromWallet(api, {
    payer: PAYER,
    recipient: PAYER,
    whole: 1,
    listTxs: async () => {
      polls += 1;
      if (polls === 1) return { txs: [{ hash: "aa".repeat(32) }] };
      return { txs: [{ hash: `0x${"bb".repeat(32)}` }, { hash: "aa".repeat(32) }] };
    },
  });
  assert.equal(result.ok, true);
  assert.equal(result.payTx, "bb".repeat(32));
  assert.equal(calls[0].outputs[0].kind, "unshielded");
  assert.equal(calls[0].outputs[0].value, 1_000_000n);
  assert.equal(calls[0].outputs[0].recipient, PAYER);
  assert.equal(calls[0].options.payFees, true);
  assert.equal(calls[1].submit, "sealed-tx");
});

test("a void submit is not treated as a missing payment", async () => {
  let polls = 0;
  const result = await payFromWallet(
    {
      makeTransfer: async () => ({ tx: "sealed" }),
      submitTransaction: async () => undefined,
    },
    {
      payer: OTHER,
      recipient: PAYER,
      whole: 2,
      listTxs: async () => {
        polls += 1;
        return { txs: polls < 3 ? [] : [{ hash: "cc".repeat(32) }] };
      },
    },
  );
  assert.equal(result.ok, true);
  assert.equal(result.payTx, "cc".repeat(32));
});

test("kind native is not sent", async () => {
  let kind = "";
  await payFromWallet(
    {
      makeTransfer: async (outputs) => {
        kind = outputs[0].kind;
        throw new Error("user rejected");
      },
      submitTransaction: async () => undefined,
    },
    {
      payer: PAYER,
      recipient: OTHER,
      whole: 1,
      listTxs: async () => ({ txs: [] }),
    },
  );
  assert.equal(kind, "unshielded");
});
