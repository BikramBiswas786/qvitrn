/**
 * Server glue for the Hedera seat (Person 3). TESTNET ONLY.
 * Own helpers on purpose: nothing here is shared with the Midnight or Starknet desks.
 */
import { HEDERA_MIRROR, HEDERA_OPERATOR_ID } from "./config.mjs";
import { memoryStore, sqlStore, type HederaStore } from "./store.mjs";
import { HEDERA_SESSION_COOKIE, openSession, readCookieValue, sessionKey } from "./session.mjs";

/** Any Vercel deployment (production or preview) or a production build is strict. */
export function hederaStrict(): boolean {
  return Boolean(process.env.VERCEL_ENV) || process.env.NODE_ENV === "production";
}

export function hederaJson(body: unknown, status = 200, cookies: string[] = []) {
  const headers = new Headers({ "content-type": "application/json", "cache-control": "no-store" });
  for (const cookie of cookies) headers.append("set-cookie", cookie);
  return new Response(JSON.stringify(body), { status, headers });
}

export function hederaPublicOrigin(request: Request) {
  const forwardedHost = request.headers.get("x-forwarded-host");
  const host = (forwardedHost ? forwardedHost.split(",")[0].trim() : "") || request.headers.get("host") || new URL(request.url).host;
  const forwardedProto = request.headers.get("x-forwarded-proto");
  const proto = (forwardedProto ? forwardedProto.split(",")[0].trim() : "") || new URL(request.url).protocol.replace(":", "");
  return `${proto}://${host}`;
}

export function hederaSameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  try {
    return new URL(origin).host === new URL(hederaPublicOrigin(request)).host;
  } catch {
    return false;
  }
}

/** Prefer the platform-set client address; a client cannot overwrite x-vercel-forwarded-for. */
export function hederaClientIp(request: Request) {
  const pick = (name: string) => request.headers.get(name)?.split(",")[0]?.trim() || "";
  return pick("x-vercel-forwarded-for") || pick("x-real-ip") || pick("x-forwarded-for") || "unknown";
}

export function hederaSessionKey() {
  return sessionKey(process.env as Record<string, string | undefined>, hederaStrict());
}

export function hederaSessionFrom(request: Request) {
  const raw = readCookieValue(request.headers.get("cookie") ?? "", HEDERA_SESSION_COOKIE);
  if (!raw) return null;
  return openSession(raw, { key: hederaSessionKey() });
}

const g = globalThis as typeof globalThis & { __qvHederaMemoryStore__?: HederaStore };

/** Durable Postgres store when DATABASE_URL is set; otherwise an in-process store (refused for live writes when strict). */
export async function hederaStore(): Promise<HederaStore> {
  try {
    const db = await import("@/lib/db");
    if (db.dbSource === "neon") return sqlStore(await db.getSql());
  } catch {
    /* fall through */
  }
  g.__qvHederaMemoryStore__ ??= memoryStore();
  return g.__qvHederaMemoryStore__;
}

/** Desk account balance in tinybar from the testnet mirror, or null if the mirror does not answer. */
export async function hederaOperatorBalance(): Promise<number | null> {
  const id = process.env.HEDERA_OPERATOR_ID || HEDERA_OPERATOR_ID;
  try {
    const response = await fetch(`${HEDERA_MIRROR}/api/v1/accounts/${id}?transactions=false`, { signal: AbortSignal.timeout(5000) });
    if (!response.ok) return null;
    const body = (await response.json()) as { balance?: { balance?: number } };
    return typeof body.balance?.balance === "number" ? body.balance.balance : null;
  } catch {
    return null;
  }
}
