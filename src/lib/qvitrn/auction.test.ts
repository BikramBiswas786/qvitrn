import assert from "node:assert/strict";
import { generateKeyPairSync, sign as cryptoSign } from "node:crypto";
import { describe, it } from "node:test";
import { clearUniformPrice } from "./auction/clear.ts";
import { commitAuctionOrder } from "./auction/commitment.ts";
import { AuctionEngine } from "./auction/engine.ts";
import { MemoryAuctionStore } from "./auction/store.ts";
import { PRIVACY_MODEL } from "./auction/types.ts";
import { commitSignatureMessage } from "./auction/verify.ts";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { verifyClientSignature } from "./auction/verify.ts";

function ed25519Client() {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const publicKeyHex = publicKey.export({ type: "spki", format: "der" }).toString("hex");
  const sign = (message: Uint8Array) =>
    bytesToHex(cryptoSign(null, Buffer.from(message), privateKey));
  return { publicKeyHex, sign, keyAlg: "ed25519" as const };
}

describe("clearUniformPrice", () => {
  it("picks a clearing price that maximises matched volume", () => {
    // At 100: demand 10 / supply 4 → 4. At 105–110: demand 5 / supply 10 → 5.
    const result = clearUniformPrice([
      { orderId: "b1", side: "bid", price: 110, size: 5, salt: "s", account: "A", revealedAt: 1 },
      { orderId: "b2", side: "bid", price: 100, size: 5, salt: "s", account: "B", revealedAt: 1 },
      { orderId: "a1", side: "ask", price: 90, size: 4, salt: "s", account: "C", revealedAt: 1 },
      { orderId: "a2", side: "ask", price: 105, size: 6, salt: "s", account: "D", revealedAt: 1 },
    ]);
    assert.equal(result.matchedVolume, 5);
    assert.equal(result.clearingPrice, 107); // midpoint of maximisers 105 and 110
    assert.equal(result.tieBreak, "midpoint-of-max-volume-prices");
    assert.equal(
      result.fills.reduce((n, f) => n + f.size, 0),
      result.matchedVolume,
    );
  });

  it("applies midpoint tie-break across maximising prices", () => {
    // Flat cross: every price in [100, 110] clears volume 10.
    const result = clearUniformPrice([
      { orderId: "b1", side: "bid", price: 110, size: 10, salt: "s", account: "A", revealedAt: 1 },
      { orderId: "a1", side: "ask", price: 100, size: 10, salt: "s", account: "C", revealedAt: 1 },
    ]);
    assert.equal(result.matchedVolume, 10);
    assert.equal(result.clearingPrice, 105);
  });

  it("pro-rata splits size at the clearing-price margin", () => {
    const result = clearUniformPrice([
      { orderId: "b1", side: "bid", price: 100, size: 6, salt: "s", account: "A", revealedAt: 1 },
      { orderId: "b2", side: "bid", price: 100, size: 6, salt: "s", account: "B", revealedAt: 1 },
      { orderId: "a1", side: "ask", price: 100, size: 6, salt: "s", account: "C", revealedAt: 1 },
    ]);
    assert.equal(result.clearingPrice, 100);
    assert.equal(result.matchedVolume, 6);
    const byBid = new Map<string, number>();
    for (const f of result.fills) {
      byBid.set(f.bidOrderId, (byBid.get(f.bidOrderId) ?? 0) + f.size);
    }
    assert.equal(byBid.get("b1"), 3);
    assert.equal(byBid.get("b2"), 3);
  });
});

describe("AuctionEngine commit-reveal", () => {
  it("rejects a reveal that does not match the commitment", async () => {
    const store = new MemoryAuctionStore();
    const engine = new AuctionEngine(store, {
      commitWindowMs: 60_000,
      revealWindowMs: 60_000,
      minPrice: 1,
      maxPrice: 1_000,
      minSize: 1,
      maxSize: 100,
      minMargin: 1,
    });
    const client = ed25519Client();
    const t0 = 1_000_000;
    await engine.openBatch(42, t0);

    const fields = {
      side: "bid" as const,
      price: 100,
      size: 5,
      salt: "abc",
      account: "0.0.11132244",
    };
    const commitment = commitAuctionOrder(fields);
    const message = commitSignatureMessage({
      batchHeight: 42,
      commitment,
      account: fields.account,
      marginRef: "m-1",
      marginAmount: 5,
    });
    const committed = await engine.commit(
      {
        batchHeight: 42,
        commitment,
        publicKeyHex: client.publicKeyHex,
        signatureHex: client.sign(message),
        keyAlg: client.keyAlg,
        marginRef: "m-1",
        marginAmount: 5,
        account: fields.account,
      },
      t0 + 10,
    );
    assert.equal(committed.ok, true);
    if (!committed.ok) return;

    const bad = await engine.reveal(
      {
        batchHeight: 42,
        orderId: committed.value.orderId,
        ...fields,
        price: 101,
      },
      t0 + 20,
    );
    assert.equal(bad.ok, false);
    if (!bad.ok) assert.match(bad.detail, /hash mismatch/i);
  });

  it("rejects a late reveal after the reveal window", async () => {
    const store = new MemoryAuctionStore();
    const engine = new AuctionEngine(store, {
      commitWindowMs: 100,
      revealWindowMs: 100,
      minPrice: 1,
      maxPrice: 1_000,
      minSize: 1,
      maxSize: 100,
      minMargin: 1,
    });
    const client = ed25519Client();
    const t0 = 5_000_000;
    await engine.openBatch(7, t0);

    const fields = {
      side: "ask" as const,
      price: 50,
      size: 2,
      salt: "late",
      account: "0.0.10729772",
    };
    const commitment = commitAuctionOrder(fields);
    const message = commitSignatureMessage({
      batchHeight: 7,
      commitment,
      account: fields.account,
      marginRef: "m-late",
      marginAmount: 2,
    });
    const committed = await engine.commit(
      {
        batchHeight: 7,
        commitment,
        publicKeyHex: client.publicKeyHex,
        signatureHex: client.sign(message),
        keyAlg: client.keyAlg,
        marginRef: "m-late",
        marginAmount: 2,
        account: fields.account,
      },
      t0 + 10,
    );
    assert.equal(committed.ok, true);
    if (!committed.ok) return;

    const late = await engine.reveal(
      {
        batchHeight: 7,
        orderId: committed.value.orderId,
        ...fields,
      },
      t0 + 100 + 100 + 1,
    );
    assert.equal(late.ok, false);
    if (!late.ok) assert.match(late.detail, /late reveal/i);
  });

  it("builds a Stage 7 forfeiture plan for non-revealers on settle", async () => {
    const store = new MemoryAuctionStore();
    const engine = new AuctionEngine(store, {
      commitWindowMs: 50,
      revealWindowMs: 50,
      minPrice: 1,
      maxPrice: 1_000,
      minSize: 1,
      maxSize: 100,
      minMargin: 1,
    });
    const bidder = ed25519Client();
    const asker = ed25519Client();
    const t0 = 9_000_000;
    await engine.openBatch(99, t0);

    const bid = {
      side: "bid" as const,
      price: 120,
      size: 4,
      salt: "bid-salt",
      account: "0.0.10728892",
    };
    const ask = {
      side: "ask" as const,
      price: 100,
      size: 4,
      salt: "ask-salt",
      account: "0.0.10721162",
    };

    async function commitOne(
      fields: typeof bid | typeof ask,
      client: ReturnType<typeof ed25519Client>,
      marginRef: string,
    ) {
      const commitment = commitAuctionOrder(fields);
      const message = commitSignatureMessage({
        batchHeight: 99,
        commitment,
        account: fields.account,
        marginRef,
        marginAmount: 4,
      });
      return engine.commit(
        {
          batchHeight: 99,
          commitment,
          publicKeyHex: client.publicKeyHex,
          signatureHex: client.sign(message),
          keyAlg: client.keyAlg,
          marginRef,
          marginAmount: 4,
          account: fields.account,
        },
        t0 + 5,
      );
    }

    const bidCommit = await commitOne(bid, bidder, "margin-bid");
    const askCommit = await commitOne(ask, asker, "margin-ask");
    assert.equal(bidCommit.ok, true);
    assert.equal(askCommit.ok, true);
    if (!bidCommit.ok || !askCommit.ok) return;

    // Only the bid reveals; ask stays dark → forfeiture plan.
    const revealed = await engine.reveal(
      { batchHeight: 99, orderId: bidCommit.value.orderId, ...bid },
      t0 + 60,
    );
    assert.equal(revealed.ok, true);

    const settled = await engine.settle(99, t0 + 50 + 50 + 1);
    assert.equal(settled.ok, true);
    if (!settled.ok) return;

    assert.equal(settled.value.phase, "SETTLED");
    assert.equal(settled.value.privacyModel, PRIVACY_MODEL);
    assert.equal(settled.value.ciphertextComparison, false);
    assert.equal(settled.value.forfeitures.length, 1);
    const plan = settled.value.forfeitures[0]!;
    assert.equal(plan.reason, "non_reveal");
    assert.equal(plan.ledgerSubmit, false);
    assert.equal(plan.orderId, askCommit.value.orderId);
    assert.equal(plan.amount, 4);
    assert.equal(plan.status, "awaiting_signatures");
    assert.equal(plan.signers.length, 2);
  });

  it("labels privacy as commit-reveal with no homomorphic claim", async () => {
    const store = new MemoryAuctionStore();
    const engine = new AuctionEngine(store);
    const opened = await engine.openBatch(1, Date.now());
    assert.equal(opened.ok, true);
    if (!opened.ok) return;
    assert.equal(opened.value.privacyModel, "commit-reveal");
    assert.equal(opened.value.ciphertextComparison, false);
    assert.equal(PRIVACY_MODEL, "commit-reveal");
  });

  it("accepts an ML-DSA-65 commit and rejects a secret key", async () => {
    const store = new MemoryAuctionStore();
    const engine = new AuctionEngine(store, {
      commitWindowMs: 60_000,
      revealWindowMs: 60_000,
      minPrice: 1,
      maxPrice: 1_000,
      minSize: 1,
      maxSize: 100,
      minMargin: 1,
    });
    const { publicKey, secretKey } = ml_dsa65.keygen();
    const t0 = 2_000_000;
    await engine.openBatch(3, t0);
    const fields = {
      side: "bid" as const,
      price: 40,
      size: 2,
      salt: "lattice",
      account: "0.0.11132244",
    };
    const commitment = commitAuctionOrder(fields);
    const message = commitSignatureMessage({
      batchHeight: 3,
      commitment,
      account: fields.account,
      marginRef: "m-pq",
      marginAmount: 2,
    });
    const committed = await engine.commit(
      {
        batchHeight: 3,
        commitment,
        publicKeyHex: bytesToHex(publicKey),
        signatureHex: bytesToHex(ml_dsa65.sign(message, secretKey)),
        keyAlg: "ml-dsa-65",
        marginRef: "m-pq",
        marginAmount: 2,
        account: fields.account,
      },
      t0 + 1,
    );
    assert.equal(committed.ok, true);
    assert.equal(
      verifyClientSignature({
        publicKeyHex: bytesToHex(secretKey),
        signatureHex: bytesToHex(ml_dsa65.sign(message, secretKey)),
        message,
        keyAlg: "ml-dsa-65",
      }),
      false,
    );
  });
});
