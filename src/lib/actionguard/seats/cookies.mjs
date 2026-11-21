import { asChain } from "./ids.mjs";

const SAFE = /[^a-zA-Z0-9]/g;

/** @param {string} deskId */
function safeDesk(deskId) {
  return String(deskId || "none").replace(SAFE, "_").slice(0, 48);
}

/** @param {unknown} seat @param {string} [deskId] */
export function tokenCookieName(seat, deskId) {
  const chain = asChain(seat);
  if (!chain) return "";
  if (!deskId) return `ag_gh_${chain}`;
  return `ag_gh_${chain}_${safeDesk(deskId)}`;
}

/** @param {unknown} seat @param {string} [deskId] */
export function appCookieName(seat, deskId) {
  const chain = asChain(seat);
  if (!chain) return "";
  if (!deskId) return `ag_app_${chain}`;
  return `ag_app_${chain}_${safeDesk(deskId)}`;
}

/** @param {unknown} seat */
export function handshakeDeskCookie(seat) {
  const chain = asChain(seat);
  return chain ? `ag_desk_${chain}` : "";
}

/** @param {unknown} seat */
export function railSessionCookie(seat) {
  const chain = asChain(seat);
  return chain ? `ag_rail_${chain}` : "";
}

/** @param {string} deskId */
export function legacyTokenCookieName(deskId) {
  if (!deskId) return "ag_gh";
  return `ag_gh_${safeDesk(deskId)}`;
}

/** @param {string} [deskId] */
export function legacyAppCookieName(deskId) {
  return `ag_app_${safeDesk(deskId || "none")}`;
}

export const RAIL_COOKIE_PATH = "/api/rail";
export const ACTION_GUARD_COOKIE_PATH = "/api/action-guard";
