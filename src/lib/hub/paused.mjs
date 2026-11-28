/**
 * When the free hub desks cannot write. The rule is the same as /ready: the desk stops before the
 * operator's last 5 HBAR (ledger.server.ts RESERVE_TINY), and it cannot write at all without its key.
 */

export const WRITE_RESERVE_HBAR = 5;

export const PAUSED_BANNER = "Preview: writing to the public test log is paused right now. You can still check receipts.";

export const PAUSED_DETAIL = "Nothing was written. Writing to the public test log is paused. No sequence.";

/**
 * @param {{ operatorReady: boolean, balanceHbar: string | null }} status
 * @returns {"paused" | "open" | "unknown"} "unknown" when the balance could not be read: not claimed as paused
 */
export function isWritePaused(status) {
  if (!status.operatorReady) return "paused";
  if (status.balanceHbar === null || status.balanceHbar === undefined) return "unknown";
  const balance = Number(status.balanceHbar);
  if (!Number.isFinite(balance)) return "unknown";
  return balance < WRITE_RESERVE_HBAR ? "paused" : "open";
}

/**
 * A reserve refusal is not an unset key, and it is not the visitor's to fix. Other details pass through.
 * @param {string} detail
 */
export function pausedDetail(detail) {
  return /operator reserve is held/i.test(detail) ? PAUSED_DETAIL : detail;
}
