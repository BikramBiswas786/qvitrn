import assert from "node:assert/strict";
import test from "node:test";
import { freshestHash, payFromWallet, signShieldedDownload, startReceiptTransfer } from "./wallet-pay.mjs";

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

test("the receipt is the newest block, not the oldest hash the indexer sends first", () => {
  const old = "9d4687cd30515734a75626829d53232ff54c1d6152cc5de227fa44a3e991d3fd";
  const registered = "ef2814db7778eb67740fb70df6b06bb25ba2d7fb9dbf5903e816f49fb30c79da";
  const paid = "542b874c00d72cdacdacbc010605af15dd85fb8ddc5296cb3a87a5635fa98b55";
  const txs = [
    { hash: old, block: 161666 },
    { hash: registered, block: 294521 },
    { hash: paid, block: 294555 },
  ];
  assert.equal(freshestHash(txs, []), paid);
  assert.equal(freshestHash(txs, [old, registered]), paid);
  assert.equal(freshestHash(txs, [old, registered, paid]), "");
});

test("a Wallet.Proving refusal is not described as a dust or sync problem", async () => {
  const cause = Object.assign(new Error(""), {
    _id: "FiberFailure",
    cause: { _id: "Cause", _tag: "Fail", error: { _tag: "Wallet.Proving" } },
  });
  const result = await payFromWallet(
    {
      makeTransfer: async () => {
        throw cause;
      },
      submitTransaction: async () => undefined,
      getDustBalance: async () => ({ balance: 25006631470592000000n, cap: 25035000000000000000n }),
      getUnshieldedBalances: async () => ({ ["0000000000000000000000000000000000000000000000000000000000000000"]: 5007000000n }),
    },
    {
      payer: PAYER,
      recipient: PAYER,
      whole: 1,
      listTxs: async () => ({ txs: [] }),
    },
  );
  assert.equal(result.ok, false);
  assert.equal(result.submitted, false);
  assert.match(result.detail, /Run in this app \(WASM\)/);
  assert.doesNotMatch(result.detail, /zero-dust|refilling|reset the Midnight account sync/);
});

test("a mint receipt is an unshielded 1 tNIGHT send to the same address", async () => {
  let output;
  const made = await startReceiptTransfer(
    {
      makeTransfer: async (outputs, options) => {
        output = { outputs, options };
        return { tx: "receipt-tx" };
      },
    },
    PAYER,
  );
  assert.equal(made.tx, "receipt-tx");
  assert.equal(output.outputs[0].kind, "unshielded");
  assert.equal(output.outputs[0].value, 1_000_000n);
  assert.equal(output.outputs[0].recipient, PAYER);
  assert.equal(output.options.payFees, true);
});

test("a download signature is a shielded transfer to the wallet's own shielded address", async () => {
  const calls = [];
  let history = 0;
  const result = await signShieldedDownload({
    getShieldedAddresses: async () => ({ shieldedAddress: "mn_shield-addr_preview1abc" }),
    getShieldedBalances: async () => ({ ["aa".repeat(32)]: 5n }),
    getTxHistory: async () => {
      history += 1;
      return history === 1 ? [] : [{ txHash: "bb".repeat(32) }];
    },
    makeTransfer: async (outputs, options) => {
      calls.push({ outputs, options });
      return { tx: "shielded-tx" };
    },
    submitTransaction: async (tx) => {
      calls.push({ submit: tx });
    },
  });
  assert.equal(result.ok, true);
  assert.equal(result.txHash, "bb".repeat(32));
  assert.equal(calls[0].outputs[0].kind, "shielded");
  assert.equal(calls[0].outputs[0].type, "aa".repeat(32));
  assert.equal(calls[0].outputs[0].tokenType, "aa".repeat(32));
  assert.equal(calls[0].outputs[0].recipient, "mn_shield-addr_preview1abc");
  assert.equal(calls[0].outputs[0].value, 1n);
  assert.equal(calls[0].options.payFees, true);
  assert.equal(calls[1].submit, "shielded-tx");
});
