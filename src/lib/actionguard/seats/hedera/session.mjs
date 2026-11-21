/**
 * Hedera seat live-write session. TESTNET ONLY.
 *
 * A session is granted only after the caller signs a short-lived challenge with
 * the ECDSA key of an allowed Hedera testnet account (checked against the
 * mirror node). The Origin header is not treated as authentication.
 * Independent of the shared /api/rail/session cookie and the shared ACTION_GUARD_COOKIE_KEY.
 * The cookie is sent only to this seat's endpoints (HEDERA_COOKIE_PATHS).
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { ENV, HEDERA_COOKIE_PATHS, HEDERA_SESSION_COOKIE, isAccountId } from "./config.mjs";

export { HEDERA_SESSION_COOKIE };
export const HEDERA_CHALLENGE_TTL_MS = 5 * 60 * 1000;
export const HEDERA_SESSION_TTL_MS = 15 * 60 * 1000;
export const HEDERA_SESSION_VERSION = "q-vitrn/hedera-seat-session@1";

const g = /** @type {{ __qvHederaDevSessionKey__?: Buffer }} */ (/** @type {unknown} */ (globalThis));

/**
 * @param {Record<string, string | undefined>} env
 * @param {boolean} production
 * @returns {Buffer | null}
 */
export function sessionKey(env, production) {
  const raw = env[ENV.sessionKey];
  if (raw) return createHash("sha256").update(`q-vitrn/hedera-seat|${raw}`).digest();
  if (production) return null;
  // Development only: a per-process key. Sessions end on restart.
  g.__qvHederaDevSessionKey__ ??= randomBytes(32);
  return g.__qvHederaDevSessionKey__;
}

/** @param {Buffer} key @param {string} text */
function mac(key, text) {
  return createHmac("sha256", key).update(text).digest("base64url");
}

/** @param {Buffer} key @param {Record<string, unknown>} payload */
function seal(key, payload) {
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  return `${body}.${mac(key, body)}`;
}

/** @param {Buffer} key @param {unknown} token */
function open(key, token) {
  if (typeof token !== "string" || token.length > 2048) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [body, tag] = parts;
  const want = Buffer.from(mac(key, body));
  const got = Buffer.from(tag);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  try {
    return JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    return null;
  }
}

/** @param {{ account: string, site: string, nonce: string, exp: number }} input */
export function challengeMessage({ account, site, nonce, exp }) {
  return [
    HEDERA_SESSION_VERSION,
    "Open a Hedera testnet live-write session for the Person 3 desk.",
    `account: ${account}`,
    `site: ${site}`,
    `nonce: ${nonce}`,
    `expires: ${new Date(exp).toISOString()}`,
  ].join("\n");
}

/**
 * @param {{ account: string, site: string, key: Buffer, now?: number }} input
 */
export function issueChallenge({ account, site, key, now = Date.now() }) {
  if (!isAccountId(account)) return { ok: false, detail: "Account id looks like 0.0.123." };
  const nonce = randomBytes(16).toString("hex");
  const exp = now + HEDERA_CHALLENGE_TTL_MS;
  const challenge = seal(key, { t: "challenge", a: account, s: site, n: nonce, e: exp });
  return { ok: true, challenge, message: challengeMessage({ account, site, nonce, exp }), nonce, exp };
}

/**
 * @param {unknown} token
 * @param {{ key: Buffer, site: string, now?: number }} input
 * @returns {{ account: string, nonce: string, exp: number, message: string } | null}
 */
export function openChallenge(token, { key, site, now = Date.now() }) {
  const p = open(key, token);
  if (!p || p.t !== "challenge" || !isAccountId(p.a) || typeof p.n !== "string" || typeof p.e !== "number") return null;
  if (p.s !== site || p.e <= now) return null;
  return { account: p.a, nonce: p.n, exp: p.e, message: challengeMessage({ account: p.a, site: p.s, nonce: p.n, exp: p.e }) };
}

/** @param {{ account: string, key: Buffer, now?: number }} input */
export function issueSession({ account, key, now = Date.now() }) {
  const exp = now + HEDERA_SESSION_TTL_MS;
  return { token: seal(key, { t: "session", v: HEDERA_SESSION_VERSION, chain: "hedera", seat: "3", a: account, e: exp }), exp };
}

/**
 * @param {unknown} token
 * @param {{ key: Buffer | null, now?: number }} input
 * @returns {{ account: string, exp: number } | null}
 */
export function openSession(token, { key, now = Date.now() }) {
  if (!key) return null;
  const p = open(key, token);
  if (!p || p.t !== "session" || p.v !== HEDERA_SESSION_VERSION || p.chain !== "hedera" || !isAccountId(p.a) || typeof p.e !== "number") return null;
  if (p.e <= now) return null;
  return { account: p.a, exp: p.e };
}

/** @param {string} header @param {string} name */
export function readCookieValue(header, name) {
  for (const part of String(header || "").split(";")) {
    const [k, ...rest] = part.trim().split("=");
    if (k === name) return decodeURIComponent(rest.join("="));
  }
  return "";
}

/**
 * One Set-Cookie value per seat endpoint path, so the cookie never reaches another seat's route.
 * @param {string} value @param {{ secure: boolean, maxAgeSec: number }} opts
 * @returns {string[]}
 */
export function sessionCookies(value, { secure, maxAgeSec }) {
  return HEDERA_COOKIE_PATHS.map((cookiePath) => {
    const parts = [`${HEDERA_SESSION_COOKIE}=${encodeURIComponent(value)}`, "HttpOnly", "SameSite=Strict", `Path=${cookiePath}`, `Max-Age=${maxAgeSec}`];
    if (secure) parts.push("Secure");
    return parts.join("; ");
  });
}
