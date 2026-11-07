import type { CommitRecord, ForfeiturePlan } from "./types.ts";

/**
 * Build a Stage 7-style multi-sig forfeiture plan for a non-revealer.
 * Mirrors createTransferPlan in stages.ts without importing that module
 * (keeps node:test free of extensionless Vite imports).
 * Dry-run only: ledgerSubmit is always false. Never reads HEDERA_OPERATOR_KEY.
 */
export function buildForfeiturePlan(input: {
  order: CommitRecord;
  batchHeight: number;
  treasury: string;
  signers: [string, string];
}): ForfeiturePlan {
  return {
    from: input.order.account,
    to: input.treasury,
    amount: input.order.marginAmount,
    signers: input.signers,
    signatures: [],
    status: "awaiting_signatures",
    reason: "non_reveal",
    orderId: input.order.orderId,
    batchHeight: input.batchHeight,
    marginRef: input.order.marginRef,
    ledgerSubmit: false,
  };
}
