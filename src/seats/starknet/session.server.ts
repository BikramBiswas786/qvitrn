/**
 * Person 2 write session. A live write needs a cookie that only this server can mint (HMAC with
 * STARKNET_SESSION_SECRET), and it is minted only for someone who knows STARKNET_DESK_CODE.
 * The cookie also pins the ML-DSA public key fingerprint the desk will sign with.
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { COOKIE_PATH, ENV, SESSION_COOKIE, SESSION_TTL_MS } from "./config.mjs";

type Env = Record<string, string | undefined>;

export type StarknetSession = { sid: string; fp: string; deskId: string; exp: number };

const MIN_SECRET = 32;

function secretOf(env: Env) {
  const value = (env[ENV.sessionSecret] ?? "").trim();
  return value.length >= MIN_SECRET ? value : "";
}

function codeOf(env: Env) {
  return (env[ENV.deskCode] ?? "").trim();
}

export function sessionConfig(env: Env = process.env) {
  return { secret: Boolean(secretOf(env)), code: codeOf(env).length >= 8 };
}

function b64url(input: Buffer | string) {
  return Buffer.from(input).toString("base64url");
}

function sign(body: string, secret: string) {
  return createHmac("sha256", secret).update(`${SESSION_COOKIE}.${body}`).digest("base64url");
}

export function codeMatches(given: unknown, env: Env = process.env) {
  const code = codeOf(env);
  if (code.length < 8) return false;
  const a = createHash("sha256").update(String(given ?? "")).digest();
  const b = createHash("sha256").update(code).digest();
  return timingSafeEqual(a, b);
}

export function mintSession(input: { fp: string; deskId: string }, env: Env = process.env, now = Date.now()) {
  const secret = secretOf(env);
  if (!secret) throw new Error(`${ENV.sessionSecret} is not set (at least ${MIN_SECRET} characters).`);
  const session: StarknetSession = { sid: randomBytes(12).toString("hex"), fp: input.fp, deskId: input.deskId, exp: now + SESSION_TTL_MS };
  const body = b64url(JSON.stringify(session));
  return { session, value: `${body}.${sign(body, secret)}` };
}

export function openSession(value: string, env: Env = process.env, now = Date.now()): StarknetSession | null {
  const secret = secretOf(env);
  if (!secret || !value) return null;
  const [body, mac] = value.split(".");
  if (!body || !mac) return null;
  const expected = Buffer.from(sign(body, secret));
  const got = Buffer.from(mac);
  if (expected.length !== got.length || !timingSafeEqual(expected, got)) return null;
  try {
    const session = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as StarknetSession;
    if (!session?.sid || !/^[0-9a-f]{64}$/.test(session.fp) || !(session.exp > now)) return null;
    return session;
  } catch {
    return null;
  }
}

export function readCookieValue(header: string | null, name = SESSION_COOKIE) {
  for (const part of (header ?? "").split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return decodeURIComponent(rest.join("="));
  }
  return "";
}

export function sessionCookie(value: string, secure: boolean, maxAgeSeconds = Math.floor(SESSION_TTL_MS / 1000)) {
  return [
    `${SESSION_COOKIE}=${encodeURIComponent(value)}`,
    "HttpOnly",
    "SameSite=Strict",
    `Path=${COOKIE_PATH}`,
    `Max-Age=${maxAgeSeconds}`,
    secure ? "Secure" : "",
  ].filter(Boolean).join("; ");
}

/** Failed desk-code attempts per address, in this instance. */
const failures = new Map<string, number[]>();
const FAIL_WINDOW = 15 * 60 * 1000;
const FAIL_CAP = 5;

export function codeAttemptAllowed(ip: string, now = Date.now()) {
  const hits = (failures.get(ip) ?? []).filter((at) => now - at < FAIL_WINDOW);
  failures.set(ip, hits);
  return hits.length < FAIL_CAP;
}

export function noteCodeFailure(ip: string, now = Date.now()) {
  const hits = (failures.get(ip) ?? []).filter((at) => now - at < FAIL_WINDOW);
  hits.push(now);
  failures.set(ip, hits);
}
