/**
 * Per-person desk notices. A notice is stored only under one desk id.
 * github:<login> and browser:<id> never share a list. Nothing here is global.
 */

import { asChain } from "./seats/ids.mjs";
import { browserIdKey, LEGACY_BROWSER_ID_KEY } from "./seats/storage.mjs";

export const LOCAL_ID_KEY = "qv-desk-id@1";

/** @param {string} deskId */
export function noticeKey(deskId) {
  const text = String(deskId || "");
  if (/^(midnight|starknet|hedera):/.test(text)) return `qv-desk-notices@2:${text}`;
  return `qv-desk-notices@1:${text}`;
}

/**
 * @param {{ getItem(key: string): string | null, setItem(key: string, value: string): void }} storage
 * @param {unknown} [seat]
 */
export function browserDeskId(storage, seat) {
  const chain = asChain(seat);
  const key = chain ? browserIdKey(chain) : LEGACY_BROWSER_ID_KEY;
  let id = storage.getItem(key) ?? "";
  if (chain === "hedera" && !id) id = storage.getItem(LEGACY_BROWSER_ID_KEY) ?? "";
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    id = crypto.randomUUID();
    storage.setItem(key, id);
  }
  return chain ? `${chain}:browser:${id}` : `browser:${id}`;
}

/**
 * A GitHub login gets its own desk. Anyone else stays on this browser's desk.
 * @param {string | null | undefined} account
 * @param {{ getItem(key: string): string | null, setItem(key: string, value: string): void }} storage
 * @param {unknown} [seat]
 */
export function deskIdFor(account, storage, seat) {
  const login = String(account ?? "").trim();
  const chain = asChain(seat);
  if (/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/.test(login)) {
    return chain ? `${chain}:github:${login}` : `github:${login}`;
  }
  return browserDeskId(storage, seat);
}

/**
 * @param {{ getItem(key: string): string | null }} storage
 * @param {string} deskId
 */
export function readNotices(storage, deskId) {
  try {
    const parsed = JSON.parse(storage.getItem(noticeKey(deskId)) || "[]");
    return Array.isArray(parsed) ? parsed.filter((item) => item && typeof item.id === "string") : [];
  } catch {
    return [];
  }
}

/**
 * @param {{ getItem(key: string): string | null, setItem(key: string, value: string): void }} storage
 * @param {string} deskId
 * @param {{ id: string, at: string, decision: string, path: string, repository: string, branch: string, digest: string, where: string, detail: string }} notice
 */
export function rememberNotice(storage, deskId, notice) {
  const list = readNotices(storage, deskId);
  if (list.some((item) => item.id === notice.id)) return list;
  const next = [notice, ...list].slice(0, 40);
  storage.setItem(noticeKey(deskId), JSON.stringify(next));
  return next;
}

/**
 * @param {{ getItem(key: string): string | null, setItem(key: string, value: string): void }} storage
 * @param {string} deskId
 * @param {string} id
 */
export function dismissNotice(storage, deskId, id) {
  const next = readNotices(storage, deskId).filter((item) => item.id !== id);
  storage.setItem(noticeKey(deskId), JSON.stringify(next));
  return next;
}

/** @param {string} source @param {string} repository @param {string} path @param {string} digest */
export function noticeId(source, repository, path, digest) {
  return `${source}:${repository}:${path}:${String(digest).slice(0, 24)}`;
}
