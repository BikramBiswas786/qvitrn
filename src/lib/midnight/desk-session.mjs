/**
 * Midnight write session. Its own cookie, its own path, its own key. Midnight only.
 * The session names seat 1, chain midnight, and one desk id. It is not read by any other rail.
 */
import { hmac } from "@noble/hashes/hmac.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, randomBytes } from "@noble/hashes/utils.js";

export const MIDNIGHT_SESSION_COOKIE = "mn_desk_session";
export const MIDNIGHT_COOKIE_PATH = "/api/rail/midnight";
export const MIDNIGHT_SESSION_MS = 15 * 60 * 1000;
export const MIDNIGHT_HEADER = "x-midnight-desk";

const te = new TextEncoder();

/** @param {Uint8Array} bytes */
function b64url(bytes) {
  return Buffer.from(bytes).toString("base64url");
}

/** @param {string} a @param {string} b */
function equal(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * @param {Uint8Array} key
 * @param {string} deskId
 * @param {number} now
 */
export function issueMidnightSession(key, deskId, now = Date.now()) {
  const body = { v: 1, chain: "midnight", seat: "1", deskId, sid: bytesToHex(randomBytes(16)), exp: now + MIDNIGHT_SESSION_MS };
  const encoded = b64url(te.encode(JSON.stringify(body)));
  const mac = b64url(hmac(sha256, key, te.encode(`mn-session@1.${encoded}`)));
  return { token: `${encoded}.${mac}`, session: body };
}

/**
 * @param {Uint8Array | null} key
 * @param {string} token
 * @param {number} now
 * @returns {{ chain: "midnight", seat: "1", deskId: string, sid: string, exp: number } | null}
 */
export function openMidnightSession(key, token, now = Date.now()) {
  if (!key || typeof token !== "string") return null;
  const [encoded, mac] = token.split(".");
  if (!encoded || !mac) return null;
  const want = b64url(hmac(sha256, key, te.encode(`mn-session@1.${encoded}`)));
  if (!equal(want, mac)) return null;
  try {
    const body = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
    if (body?.v !== 1 || body.chain !== "midnight" || body.seat !== "1" || typeof body.deskId !== "string" || !(body.exp > now)) return null;
    return body;
  } catch {
    return null;
  }
}

/** @param {string} header @param {string} name */
export function readCookieValue(header, name) {
  for (const part of String(header || "").split(";")) {
    const [k, ...rest] = part.trim().split("=");
    if (k === name) return rest.join("=");
  }
  return "";
}

/** @param {string} value @param {{ secure: boolean, maxAge: number }} options */
export function midnightCookieHeader(value, options) {
  const parts = [`${MIDNIGHT_SESSION_COOKIE}=${value}`, "HttpOnly", "SameSite=Strict", `Path=${MIDNIGHT_COOKIE_PATH}`, `Max-Age=${options.maxAge}`];
  if (options.secure) parts.push("Secure");
  return parts.join("; ");
}
