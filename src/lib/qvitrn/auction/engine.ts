import { randomUUID } from "node:crypto";
import { clearUniformPrice, type RevealedOrder } from "./clear.ts";
import { commitAuctionOrder } from "./commitment.ts";
import { buildForfeiturePlan } from "./forfeit.ts";
import { getDefaultAuctionStore, type AuctionStore } from "./store.ts";
import {
  DEFAULT_AUCTION_CONFIG,
  PRIVACY_MODEL,
  type AuctionConfig,
  type BatchRecord,
  type BatchStatusView,
  type CommitRequest,
  type RevealRequest,
} from "./types.ts";
import { commitSignatureMessage, verifyClientSignature } from "./verify.ts";

const TREASURY = "0.0.10015230";
const DEFAULT_SIGNERS: [string, string] = ["operator-desk", "arbiter-desk"];

export type EngineResult<T> = { ok: true; value: T } | { ok: false; detail: string };

export class AuctionEngine {
  private readonly store: AuctionStore;
  private readonly config: AuctionConfig;

  constructor(store: AuctionStore = getDefaultAuctionStore(), config: AuctionConfig = DEFAULT_AUCTION_CONFIG) {
    this.store = store;
    this.config = config;
  }

  async openBatch(height: number, now = Date.now()): Promise<EngineResult<BatchRecord>> {
    if (!Number.isInteger(height) || height < 0) {
      return { ok: false, detail: "batchHeight must be a non-negative integer." };
    }
    const existing = await this.store.getBatch(height);
    if (existing) return { ok: true, value: existing };

    const batch: BatchRecord = {
      height,
      phase: "OPEN_COMMIT",
      openedAt: now,
      commitClosesAt: now + this.config.commitWindowMs,
      revealClosesAt: now + this.config.commitWindowMs + this.config.revealWindowMs,
      config: { ...this.config },
      orders: [],
      clearing: null,
      forfeitures: [],
      privacyModel: PRIVACY_MODEL,
      ciphertextComparison: false,
      settledAt: null,
      failReason: null,
    };
    await this.store.putBatch(batch);
    return { ok: true, value: batch };
  }

  async commit(req: CommitRequest, now = Date.now()): Promise<EngineResult<{ orderId: string; batch: BatchStatusView }>> {
    const opened = await this.openBatch(req.batchHeight, now);
    if (!opened.ok) return opened;
    let batch = opened.value;
    batch = await this.advancePhase(batch, now);

    if (batch.phase !== "OPEN_COMMIT") {
      return { ok: false, detail: `Commit window closed (phase=${batch.phase}).` };
    }
    if (now > batch.commitClosesAt) {
      return { ok: false, detail: "Commit window closed." };
    }
    if (!req.account || !req.commitment || !req.marginRef) {
      return { ok: false, detail: "account, commitment, and marginRef are required." };
    }
    if (!Number.isInteger(req.marginAmount) || req.marginAmount < batch.config.minMargin) {
      return { ok: false, detail: `marginAmount must be an integer >= ${batch.config.minMargin}.` };
    }
    if (!/^[0-9a-fA-F]+$/.test(req.commitment) || req.commitment.length !== 96) {
      return { ok: false, detail: "commitment must be a 96-char SHA-384 hex digest." };
    }

    const message = commitSignatureMessage({
      batchHeight: req.batchHeight,
      commitment: req.commitment,
      account: req.account,
      marginRef: req.marginRef,
      marginAmount: req.marginAmount,
    });
    if (
      !verifyClientSignature({
        publicKeyHex: req.publicKeyHex,
        signatureHex: req.signatureHex,
        message,
        keyAlg: req.keyAlg,
      })
    ) {
      return { ok: false, detail: "Client signature did not verify." };
    }

    const orderId = randomUUID();
    batch.orders.push({
      ...req,
      orderId,
      committedAt: now,
      revealed: false,
    });
    await this.store.putBatch(batch);
    return { ok: true, value: { orderId, batch: toStatus(batch) } };
  }

  async reveal(req: RevealRequest, now = Date.now()): Promise<EngineResult<BatchStatusView>> {
    const existing = await this.store.getBatch(req.batchHeight);
    if (!existing) return { ok: false, detail: "Unknown batch." };
    const batch = await this.advancePhase(existing, now);

    if (batch.phase !== "REVEAL" && batch.phase !== "OPEN_COMMIT") {
      return { ok: false, detail: `Reveal not accepted in phase ${batch.phase}.` };
    }
    // Allow early reveals once commit is in, but not after reveal window.
    if (now > batch.revealClosesAt) {
      return { ok: false, detail: "Reveal window closed (late reveal)." };
    }
    if (batch.phase === "OPEN_COMMIT" && now <= batch.commitClosesAt) {
      // Still in commit: advance to REVEAL only for this check — actually keep
      // allowing reveal of own order during commit window (optional early reveal).
    }

    const order = batch.orders.find((o) => o.orderId === req.orderId);
    if (!order) return { ok: false, detail: "Unknown orderId." };
    if (order.revealed) return { ok: false, detail: "Order already revealed." };
    if (order.account !== req.account) {
      return { ok: false, detail: "Reveal account does not match commit." };
    }

    const bounds = batch.config;
    if (req.side !== "bid" && req.side !== "ask") {
      return { ok: false, detail: "side must be bid or ask." };
    }
    if (!Number.isInteger(req.price) || req.price < bounds.minPrice || req.price > bounds.maxPrice) {
      return { ok: false, detail: "price out of bounds." };
    }
    if (!Number.isInteger(req.size) || req.size < bounds.minSize || req.size > bounds.maxSize) {
      return { ok: false, detail: "size out of bounds." };
    }
    if (!req.salt) return { ok: false, detail: "salt is required." };

    const expected = commitAuctionOrder({
      side: req.side,
      price: req.price,
      size: req.size,
      salt: req.salt,
      account: req.account,
    });
    if (expected !== order.commitment) {
      return { ok: false, detail: "Reveal does not match commitment (hash mismatch)." };
    }

    order.revealed = {
      side: req.side,
      price: req.price,
      size: req.size,
      salt: req.salt,
      account: req.account,
      revealedAt: now,
    };
    await this.store.putBatch(batch);
    return { ok: true, value: toStatus(batch) };
  }

  async settle(
    height: number,
    now = Date.now(),
  ): Promise<EngineResult<BatchStatusView>> {
    const existing = await this.store.getBatch(height);
    if (!existing) return { ok: false, detail: "Unknown batch." };
    const batch = await this.advancePhase(existing, now);

    if (batch.phase === "SETTLED") return { ok: true, value: toStatus(batch) };
    if (batch.phase === "FAILED") {
      return { ok: false, detail: batch.failReason ?? "Batch failed." };
    }
    if (now < batch.revealClosesAt && batch.phase !== "REVEAL") {
      // still in commit
    }
    if (now < batch.revealClosesAt) {
      return { ok: false, detail: "Reveal window still open." };
    }

    const revealed: RevealedOrder[] = [];
    for (const order of batch.orders) {
      if (order.revealed) {
        revealed.push({ ...order.revealed, orderId: order.orderId });
      } else {
        batch.forfeitures.push(
          buildForfeiturePlan({
            order,
            batchHeight: height,
            treasury: TREASURY,
            signers: DEFAULT_SIGNERS,
          }),
        );
      }
    }

    batch.clearing = clearUniformPrice(revealed);
    batch.phase = "SETTLED";
    batch.settledAt = now;
    await this.store.putBatch(batch);
    return { ok: true, value: toStatus(batch) };
  }

  async status(height: number, now = Date.now()): Promise<EngineResult<BatchStatusView>> {
    const existing = await this.store.getBatch(height);
    if (!existing) return { ok: false, detail: "Unknown batch." };
    const batch = await this.advancePhase(existing, now);
    return { ok: true, value: toStatus(batch) };
  }

  private async advancePhase(batch: BatchRecord, now: number): Promise<BatchRecord> {
    if (batch.phase === "SETTLED" || batch.phase === "FAILED") return batch;
    let changed = false;
    if (batch.phase === "OPEN_COMMIT" && now > batch.commitClosesAt) {
      batch.phase = "REVEAL";
      changed = true;
    }
    if (changed) await this.store.putBatch(batch);
    return batch;
  }
}

function toStatus(batch: BatchRecord): BatchStatusView {
  return {
    height: batch.height,
    phase: batch.phase,
    openedAt: batch.openedAt,
    commitClosesAt: batch.commitClosesAt,
    revealClosesAt: batch.revealClosesAt,
    orderCount: batch.orders.length,
    revealedCount: batch.orders.filter((o) => o.revealed).length,
    privacyModel: batch.privacyModel,
    ciphertextComparison: false,
    clearing: batch.clearing,
    forfeitures: batch.forfeitures,
    failReason: batch.failReason,
  };
}

export function createAuctionEngine(store?: AuctionStore, config?: Partial<AuctionConfig>): AuctionEngine {
  return new AuctionEngine(store ?? getDefaultAuctionStore(), {
    ...DEFAULT_AUCTION_CONFIG,
    ...config,
  });
}
