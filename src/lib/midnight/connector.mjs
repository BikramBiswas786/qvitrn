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
 * @param {{ status?: string, networkId?: string } | null | undefined} status
 * @returns {{ ok: boolean, reason: string }}
 */
export function connectionDecision(status) {
  if (!status || status.status !== "connected") {
    return {
      ok: false,
      reason: "The wallet did not report status connected. Approve the request in the extension, then press Connect again. Nothing was stored.",
    };
  }
  if (status.networkId !== "preview") {
    const seen = status.networkId ? String(status.networkId) : "an unreadable network";
    return {
      ok: false,
      reason: `This wallet connected to ${seen}, not Preview. In Lace or 1AM, switch the network to Midnight Preview and connect again. This page will not keep a session on another network.`,
    };
  }
  return { ok: true, reason: "" };
}
