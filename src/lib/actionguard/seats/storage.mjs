/**
 * Browser storage for a repository desk is scoped to one seat/chain.
 * A box created on Midnight cannot be opened on Hedera.
 * Legacy unscoped keys (qv-desk-seal@1:) are only readable on the Hedera seat,
 * which is where the desk lived before seats existed.
 */
import { asChain } from "./ids.mjs";

export const SEAL_VERSION = "qv-desk-seal@2";
export const LEGACY_SEAL_PREFIX = "qv-desk-seal@1:";

/** @param {unknown} seat */
export function pendingKey(seat) {
  const chain = asChain(seat);
  return chain ? `qv-desk-pending@2:${chain}` : "";
}

/** @param {unknown} seat */
export function openKey(seat) {
  const chain = asChain(seat);
  return chain ? `qv-desk-open@2:${chain}` : "";
}

/** @param {unknown} seat @param {string} deskId */
export function sealKey(seat, deskId) {
  const chain = asChain(seat);
  const id = String(deskId || "").replaceAll("/", "~");
  if (!chain || !id) return "";
  return `${SEAL_VERSION}:${chain}:${id}`;
}

/** @param {string} deskId */
export function legacySealKey(deskId) {
  const id = String(deskId || "").replaceAll("/", "~");
  return id ? `${LEGACY_SEAL_PREFIX}${id}` : "";
}

/** @param {unknown} seat @param {string} deskId */
export function noticeKey(seat, deskId) {
  const chain = asChain(seat);
  if (!chain || !deskId) return "";
  return `qv-desk-notices@2:${chain}:${deskId}`;
}

/** @param {unknown} seat */
export function browserIdKey(seat) {
  const chain = asChain(seat);
  return chain ? `qv-desk-id@2:${chain}` : "";
}

export const LEGACY_NOTICE_PREFIX = "qv-desk-notices@1:";
export const LEGACY_BROWSER_ID_KEY = "qv-desk-id@1";
export const LEGACY_PENDING_KEY = "qv-desk-pending@1";
export const LEGACY_OPEN_KEY = "qv-desk-open@1";

/** @param {unknown} seat */
export function dustKey(seat) {
  const chain = asChain(seat);
  return chain === "midnight" ? "qvitrn-midnight-dust@2:midnight" : "";
}

/** @param {{ removeItem?(key: string): void }} storage @param {unknown} seat */
export function clearOpenDesk(storage, seat) {
  const key = openKey(seat);
  const pending = pendingKey(seat);
  try {
    if (key) storage.removeItem?.(key);
    if (pending) storage.removeItem?.(pending);
  } catch {
    /* private mode */
  }
}

/** @param {{ removeItem?(key: string): void }} storage */
export function clearAllOpenDesks(storage) {
  clearOpenDesk(storage, "midnight");
  clearOpenDesk(storage, "starknet");
  clearOpenDesk(storage, "hedera");
  try {
    storage.removeItem?.(LEGACY_OPEN_KEY);
    storage.removeItem?.(LEGACY_PENDING_KEY);
  } catch {
    /* private mode */
  }
}
