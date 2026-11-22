// @ts-nocheck
/**
 * Repository desk gate.
 * The passphrase never leaves the browser. A desk is one repository.
 * The sealed box is AES-GCM. The key is stretched with PBKDF2-SHA-384.
 * Another repository name cannot read the box. Patch text is not stored.
 */
import { freshDesk, normalizeRepo } from "./lead.mjs";
import { asChain } from "./seats/ids.mjs";
import { legacySealKey, openKey, pendingKey, sealKey } from "./seats/storage.mjs";

export { openKey, pendingKey };
export const PENDING_KEY = "qv-desk-pending@1";
export const OPEN_KEY = "qv-desk-open@1";
const ITERATIONS = 600_000;
const MIN_PASSPHRASE = 8;

function requireChain(seat) {
  const chain = asChain(seat);
  if (!chain) return "";
  return chain;
}


function b64(bytes) {
  let text = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    text += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(text);
}

function unb64(text) {
  const raw = atob(text);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

function same(left, right) {
  const a = String(left ?? "");
  const b = String(right ?? "");
  let diff = a.length ^ b.length;
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i += 1) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

async function stretch(password, salt, iterations = ITERATIONS) {
  const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-384", salt, iterations },
    material,
    256,
  );
  return new Uint8Array(bits);
}

async function fingerprint(raw) {
  const digest = await crypto.subtle.digest("SHA-384", new TextEncoder().encode(`qv-desk-check@1|${b64(raw)}`));
  return b64(new Uint8Array(digest));
}

async function encryptBox(rawKey, box) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await crypto.subtle.importKey("raw", rawKey, "AES-GCM", false, ["encrypt"]);
  const cipher = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    new TextEncoder().encode(JSON.stringify(box)),
  );
  return { iv: b64(iv), box: b64(new Uint8Array(cipher)) };
}

async function decryptBox(rawKey, record) {
  const key = await crypto.subtle.importKey("raw", rawKey, "AES-GCM", false, ["decrypt"]);
  const clear = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: unb64(record.iv) },
    key,
    unb64(record.box),
  );
  return JSON.parse(new TextDecoder().decode(clear));
}

function readRecord(storage, deskId, seat) {
  const chain = requireChain(seat);
  if (!chain) return null;
  try {
    const modern = JSON.parse(storage.getItem(sealKey(chain, deskId)) || "null");
    if (modern && modern.v === 1 && modern.deskId === deskId && (!modern.chain || modern.chain === chain)) return modern;
  } catch { /* ignore */ }
  if (chain !== "hedera") return null;
  try {
    const parsed = JSON.parse(storage.getItem(legacySealKey(deskId)) || "null");
    if (!parsed || parsed.v !== 1 || parsed.deskId !== deskId) return null;
    return parsed;
  } catch {
    return null;
  }
}

function passphraseError(password, creating = false) {
  const text = String(password ?? "");
  const min = creating ? MIN_PASSPHRASE : 8;
  if (text.length < min) return `Use at least ${min} characters. This is not your GitHub password.`;
  if (text.length > 200) return "That passphrase is too long.";
  return "";
}

/**
 * @param {Storage} storage
 * @param {string} repo
 * @param {string} password
 */
export async function createDesk(storage, repo, password, seat) {
  const chain = requireChain(seat);
  if (!chain) return { ok: false, detail: "Pick Person 1, Person 2, or Person 3 before opening a desk." };
  const deskId = normalizeRepo(repo);
  if (!deskId) return { ok: false, detail: "Use a repository name like owner/name." };
  const refused = passphraseError(password, true);
  if (refused) return { ok: false, detail: refused };
  if (readRecord(storage, deskId, chain)) return { ok: false, detail: "That repository desk already exists on this seat. Open it with its passphrase." };
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const raw = await stretch(password, salt, ITERATIONS);
  const box = freshDesk(deskId);
  const sealed = await encryptBox(raw, box);
  const record = {
    v: 1,
    deskId,
    kdf: "PBKDF2-SHA-384",
    iterations: ITERATIONS,
    salt: b64(salt),
    check: await fingerprint(raw),
    ...sealed,
  };
  record.chain = chain;
  storage.setItem(sealKey(chain, deskId), JSON.stringify(record));
  return {
    ok: true,
    deskId,
    chain,
    key: b64(raw),
    box,
    detail: `${deskId} is created on the ${chain} seat in this browser. The passphrase was not sent anywhere. Another seat cannot open this desk. The sample rows are not pull requests on this repository.`,
  };
}

/**
 * @param {Storage} storage
 * @param {string} repo
 * @param {string} password
 */
export async function unlockDesk(storage, repo, password, seat) {
  const chain = requireChain(seat);
  if (!chain) return { ok: false, detail: "Pick Person 1, Person 2, or Person 3 before opening a desk." };
  const deskId = normalizeRepo(repo);
  if (!deskId) return { ok: false, detail: "Use a repository name like owner/name." };
  const refused = passphraseError(password);
  if (refused) return { ok: false, detail: refused };
  const record = readRecord(storage, deskId, chain);
  if (!record) return { ok: false, missing: true, detail: "No desk for that repository on this seat. Create it first. A desk from another person is not readable here." };
  const raw = await stretch(password, unb64(record.salt), record.iterations || 80_000);
  if (!same(await fingerprint(raw), record.check)) return { ok: false, detail: "Passphrase does not open this desk." };
  try {
    const box = await decryptBox(raw, record);
    if (box?.deskId !== deskId) return { ok: false, detail: "This sealed desk does not match that repository." };
    return { ok: true, deskId, chain, key: b64(raw), box, detail: `${deskId} is open on the ${chain} seat in this tab only.` };
  } catch {
    return { ok: false, detail: "The sealed desk could not be opened." };
  }
}

/**
 * @param {Storage} storage
 * @param {string} deskId
 * @param {string} keyB64
 */
export async function readDesk(storage, deskId, keyB64, seat) {
  const chain = requireChain(seat);
  const id = normalizeRepo(deskId);
  const record = id && chain ? readRecord(storage, id, chain) : null;
  if (!record) return { ok: false, detail: "This tab has no sealed desk for that repository." };
  try {
    const box = await decryptBox(unb64(keyB64), record);
    if (box?.deskId !== id) return { ok: false, detail: "This sealed desk does not match that repository." };
    return { ok: true, box };
  } catch {
    return { ok: false, detail: "This tab could not open the sealed desk. Enter the passphrase again." };
  }
}

/**
 * @param {Storage} storage
 * @param {string} deskId
 * @param {string} keyB64
 * @param {any} box
 */
export async function writeDesk(storage, deskId, keyB64, box, seat) {
  const chain = requireChain(seat);
  const id = normalizeRepo(deskId);
  const record = id && chain ? readRecord(storage, id, chain) : null;
  if (!record) return { ok: false, detail: "Nothing was written. The desk is not on this seat." };
  const raw = unb64(keyB64);
  if (!same(await fingerprint(raw), record.check)) return { ok: false, detail: "The key does not match this desk. Nothing was written." };
  const sealed = await encryptBox(raw, box);
  storage.setItem(sealKey(chain, id), JSON.stringify({ ...record, ...sealed, chain }));
  return { ok: true };
}
