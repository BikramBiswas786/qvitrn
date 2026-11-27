/** Browser-side Midnight DApp Connector checks. No secrets. API major 4 only. */

export const SUPPORTED_API_MAJOR = 4;

/**
 * @param {string | number | null | undefined} version
 * @returns {number | null}
 */
export function apiMajor(version) {
  if (typeof version === "number" && Number.isFinite(version)) return Math.trunc(version);
  if (typeof version !== "string" || version.length === 0) return null;
  const major = Number.parseInt(version.split(".")[0], 10);
  return Number.isFinite(major) ? major : null;
}

/**
 * @param {unknown} value
 * @returns {value is { connect: Function, apiVersion?: string | number, rdns?: string, name?: string }}
 */
function isWallet(value) {
  return Boolean(value) && typeof value === "object" && typeof /** @type {{ connect?: unknown }} */ (value).connect === "function";
}

/**
 * @param {Record<string, unknown> | null | undefined} bag
 */
export function classifyWallets(bag) {
  if (!bag || typeof bag !== "object") return { compatible: [], rejected: [] };
  const rows = Object.values(bag).filter(isWallet);
  const compatible = rows.filter((wallet) => apiMajor(wallet.apiVersion) === SUPPORTED_API_MAJOR);
  const rejected = rows.filter((wallet) => apiMajor(wallet.apiVersion) !== SUPPORTED_API_MAJOR);
  compatible.sort((a, b) => Number(b.rdns === "io.lace.wallet") - Number(a.rdns === "io.lace.wallet"));
  return { compatible, rejected };
}

/**
 * Rejects if the wallet call does not settle. A hung Lace or 1AM promise
 * otherwise leaves the button disabled for minutes.
 * @template T
 * @param {Promise<T> | T | undefined} work
 * @param {number} ms
 * @param {string} detail
 * @returns {Promise<T>}
 */
export function within(work, ms, detail) {
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(detail)), ms);
  });
  return Promise.race([Promise.resolve(work), timeout]).finally(() => {
    if (timer !== undefined) clearTimeout(timer);
  });
}

/**
 * @param {{ status?: string, networkId?: string } | null | undefined} status
 * @param {string | null | undefined} [address]
 * @returns {{ ok: boolean, reason: string }}
 */
export function connectionDecision(status, address) {
  const previewAddress = typeof address === "string" && address.startsWith("mn_addr_preview");
  if (status && status.status === "connected" && status.networkId && status.networkId !== "preview") {
    return {
      ok: false,
      reason: `This wallet connected to ${status.networkId}, not Preview. In Lace or 1AM, switch the network to Midnight Preview and connect again. This page will not keep a session on another network.`,
    };
  }
  if (status && status.status === "connected" && status.networkId === "preview") {
    return { ok: true, reason: "" };
  }
  if (previewAddress) {
    return {
      ok: true,
      reason: "Signed in on the Preview address. The wallet has not confirmed a live indexer connection. This page can still show the portfolio. A payment waits until Lace or 1AM can reach Preview.",
    };
  }
  if (!status || status.status !== "connected") {
    return {
      ok: false,
      reason: "The wallet did not report status connected. If 1AM shows NETWORK UNAVAILABLE, stay on PREV and tap Retry in the wallet, then press Connect again. Nothing was stored. The red proof-server dot is not this failure.",
    };
  }
  const seen = status.networkId ? String(status.networkId) : "an unreadable network";
  return {
    ok: false,
    reason: `This wallet connected to ${seen}, not Preview. In Lace or 1AM, switch the network to Midnight Preview and connect again. This page will not keep a session on another network.`,
  };
}

/**
 * @param {unknown} cause
 */
export function explainConnectError(cause) {
  const message = cause instanceof Error ? cause.message : "The wallet did not connect.";
  if (/unreachable|indexer|rpc|network unavailable|failed to fetch|ECONN/i.test(message)) {
    return `${message} Stay on PREV in 1AM and tap Retry there, then press Connect again. Preview did not move to Blockfrost. The red proof-server dot is not this failure.`;
  }
  return message;
}
