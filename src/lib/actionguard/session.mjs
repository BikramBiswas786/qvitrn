/**
 * HttpOnly session cookies for a GitHub App installation token.
 * Encrypted only when ACTION_GUARD_COOKIE_KEY is set. Never log the payload.
 */
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

function cookieKey() {
  const raw = process.env.ACTION_GUARD_COOKIE_KEY;
  if (!raw) return null;
  return createHash("sha256").update(raw).digest();
}

export function isProductionEnv() {
  if (process.env.VERCEL_ENV) return process.env.VERCEL_ENV === "production";
  return process.env.NODE_ENV === "production";
}

export function cookieKeyMissingInProduction() {
  return isProductionEnv() && !cookieKey();
}

export function tokenStorageMode() {
  return cookieKey() ? "aes-256-gcm" : "httpOnly-cookie";
}

/** @param {any} payload */
export function sealPayload(payload) {
  const json = JSON.stringify(payload);
  const key = cookieKey();
  if (!key) {
    if (isProductionEnv()) throw new Error("ACTION_GUARD_COOKIE_KEY is not set. This production deployment will not store a cookie in the clear.");
    return `raw.${Buffer.from(json, "utf8").toString("base64url")}`;
  }
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(json, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1.${Buffer.concat([iv, tag, ciphertext]).toString("base64url")}`;
}

/** @param {string} value */
export function openPayload(value) {
  if (!value) return null;
  if (value.startsWith("raw.")) {
    if (isProductionEnv()) return null;
    try {
      return JSON.parse(Buffer.from(value.slice(4), "base64url").toString("utf8"));
    } catch {
      return null;
    }
  }
  if (!value.startsWith("v1.")) return null;
  const key = cookieKey();
  if (!key) return null;
  const buf = Buffer.from(value.slice(3), "base64url");
  if (buf.length < 12 + 16) return null;
  const iv = buf.subarray(0, 12);
  const tag = buf.subarray(12, 28);
  const ciphertext = buf.subarray(28);
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    const json = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
    return JSON.parse(json);
  } catch {
    return null;
  }
}

/** @param {string} header @param {string} name */
export function readCookie(header, name) {
  if (!header) return "";
  for (const part of header.split(";")) {
    const trimmed = part.trim();
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    if (trimmed.slice(0, eq) === name) return trimmed.slice(eq + 1);
  }
  return "";
}

/** @param {string} name @param {string} value @param {{ maxAge: number, path: string, secure: boolean }} options */
export function cookieHeader(name, value, options) {
  const parts = [
    `${name}=${value}`,
    "HttpOnly",
    "SameSite=Lax",
    `Path=${options.path}`,
    `Max-Age=${options.maxAge}`,
  ];
  if (options.secure) parts.push("Secure");
  return parts.join("; ");
}

/** @param {string | undefined} secret @param {string} body @param {string | null} signature */
export function verifyGithubSignature(secret, body, signature) {
  if (!secret || !signature || !signature.startsWith("sha256=")) return false;
  const mac = `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
  const left = Buffer.from(mac);
  const right = Buffer.from(signature);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export function newState() {
  return randomBytes(16).toString("hex");
}
