import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Abuse limits for routes that spend the operator's testnet HBAR.
 *
 * Two layers:
 * 1. Per-IP sliding window, held in this function instance's memory. Vercel can run several
 *    instances, so this is best effort. It stops one browser or one script from looping.
 * 2. A global cap read from the public mirror (topic messages or contract results in the last
 *    24 hours). The mirror is durable and shared, so this bounds total spend even across instances.
 */

type Window = { hits: number[] };
const g = globalThis as typeof globalThis & { __qvRate__?: Map<string, Window>; __qvNonceUsed__?: Map<string, number> };
const buckets: Map<string, Window> = (g.__qvRate__ ??= new Map());
const usedNonces: Map<string, number> = (g.__qvNonceUsed__ ??= new Map());

export function clientIp(request: Request): string {
  const h = request.headers;
  const raw =
    h.get("x-vercel-forwarded-for") ?? h.get("x-real-ip") ?? h.get("x-forwarded-for") ?? h.get("cf-connecting-ip") ?? "";
  const first = raw.split(",")[0]?.trim();
  return first || "unknown";
}

type Cache = {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown, options?: { ttl?: number; tags?: string[]; name?: string }): Promise<void>;
};

export let lastLimitDiag = "";

let cachePromise: Promise<Cache | null> | null = null;

/** Vercel Runtime Cache, shared by every instance in a region. Null when unavailable. */
async function sharedCache(): Promise<Cache | null> {
  cachePromise ??= import("@vercel/functions")
    .then((mod) => mod.getCache({ namespace: "qvitrn-limits" }) as unknown as Cache)
    .catch(() => null);
  return cachePromise;
}

/** Shared cache read. Undefined when the cache is unavailable or the key is missing. */
export async function sharedGet(key: string): Promise<unknown> {
  const cache = await sharedCache();
  if (!cache) return undefined;
  try {
    return await cache.get(key);
  } catch {
    return undefined;
  }
}

export async function sharedSet(key: string, value: unknown, ttlSec: number): Promise<void> {
  const cache = await sharedCache();
  if (!cache) return;
  try {
    await cache.set(key, value, { ttl: ttlSec, tags: ["qvitrn-limits"], name: "shared" });
  } catch {
    // Best effort.
  }
}

function memoryLimit(id: string, limit: number, windowMs: number, now: number): number | null {
  const slot = buckets.get(id) ?? { hits: [] };
  slot.hits = slot.hits.filter((t) => now - t < windowMs);
  if (slot.hits.length >= limit) {
    buckets.set(id, slot);
    return Math.max(1, Math.ceil((windowMs - (now - slot.hits[0])) / 1000));
  }
  slot.hits.push(now);
  buckets.set(id, slot);
  if (buckets.size > 5000) {
    for (const [k, v] of buckets) if (!v.hits.some((t) => now - t < windowMs)) buckets.delete(k);
  }
  return null;
}

/**
 * Per-key limit. Layer 1 is this instance's memory (sliding window). Layer 2 is the regional
 * Vercel Runtime Cache (fixed window), so separate instances share one count. The cache has no
 * atomic increment, so two requests in the same millisecond can both pass. That is acceptable
 * here because the mirror-counted daily caps bound the total.
 */
export async function rateLimit(
  scope: string,
  key: string,
  limit: number,
  windowMs: number,
): Promise<{ ok: true; remaining: number } | { ok: false; retryAfterSec: number; detail: string }> {
  const now = Date.now();
  const id = `${scope}:${key}`;
  const refuse = (retryAfterSec: number) => ({
    ok: false as const,
    retryAfterSec,
    detail: `Limit reached: ${limit} per ${windowMs >= 86400000 ? `${Math.round(windowMs / 86400000)} day` : `${Math.round(windowMs / 60000)} min`} from this address. Try again in ${retryAfterSec}s.`,
  });
  const local = memoryLimit(id, limit, windowMs, now);
  if (local !== null) return refuse(local);
  const cache = await sharedCache();
  if (!cache) {
    lastLimitDiag = "memory-only";
    return { ok: true, remaining: limit };
  }
  const windowIndex = Math.floor(now / windowMs);
  const cacheKey = `${id}:${windowIndex}`;
  const retryAfterSec = Math.max(1, Math.ceil(((windowIndex + 1) * windowMs - now) / 1000));
  try {
    const seen = Number((await cache.get(cacheKey)) ?? 0);
    if (seen >= limit) return refuse(retryAfterSec);
    await cache.set(cacheKey, seen + 1, { ttl: Math.ceil(windowMs / 1000), tags: ["qvitrn-limits"], name: scope });
    lastLimitDiag = `cache seen=${seen}`;
    return { ok: true, remaining: limit - seen - 1 };
  } catch (err) {
    lastLimitDiag = `cache-error ${String(err instanceof Error ? err.message : err).slice(0, 80)}`;
    return { ok: true, remaining: limit };
  }
}

/** Give back one hit (used when the guarded action failed before it changed anything). */
export async function rateLimitRelease(scope: string, key: string, windowMs: number): Promise<void> {
  const id = `${scope}:${key}`;
  const slot = buckets.get(id);
  if (slot?.hits.length) slot.hits.pop();
  const cache = await sharedCache();
  if (!cache) return;
  const cacheKey = `${id}:${Math.floor(Date.now() / windowMs)}`;
  try {
    const seen = Number((await cache.get(cacheKey)) ?? 0);
    if (seen > 0) await cache.set(cacheKey, seen - 1, { ttl: Math.ceil(windowMs / 1000), tags: ["qvitrn-limits"], name: scope });
  } catch {
    // Best effort.
  }
}

import { deskSecret } from "./desk.server";

function nonceKey(): Buffer | null {
  const secret = deskSecret();
  if (!secret) return null;
  // Derived key. The operator key itself is never used as an HMAC key or returned.
  return createHash("sha384").update("q-vitrn/desk-nonce@1\n").update(secret).digest();
}

/** A short-lived, server-issued nonce bound to scope + subject. Format: exp.rand.mac */
export function issueNonce(scope: string, subject: string, ttlMs = 10 * 60 * 1000): string | null {
  const key = nonceKey();
  if (!key) return null;
  const exp = Date.now() + ttlMs;
  const rand = randomBytes(12).toString("hex");
  const mac = createHmac("sha384", key).update(`${scope}\n${subject}\n${exp}\n${rand}`).digest("hex").slice(0, 48);
  return `${exp}.${rand}.${mac}`;
}

export async function checkNonce(
  scope: string,
  subject: string,
  nonce: string,
): Promise<{ ok: true } | { ok: false; detail: string }> {
  const key = nonceKey();
  if (!key) return { ok: false, detail: "Nonce key is not loaded." };
  const parts = nonce.split(".");
  if (parts.length !== 3 || !/^\d+$/.test(parts[0]) || !/^[0-9a-f]{24}$/.test(parts[1]) || !/^[0-9a-f]{48}$/.test(parts[2])) {
    return { ok: false, detail: "Nonce is missing or malformed. Ask the desk for one first (op: auth)." };
  }
  const exp = Number(parts[0]);
  if (Date.now() > exp) return { ok: false, detail: "Nonce expired. Ask for a new one." };
  const want = createHmac("sha384", key).update(`${scope}\n${subject}\n${exp}\n${parts[1]}`).digest("hex").slice(0, 48);
  const a = Buffer.from(want, "hex");
  const b = Buffer.from(parts[2], "hex");
  if (a.length !== b.length || !timingSafeEqual(a, b)) return { ok: false, detail: "Nonce does not match this request." };
  if (usedNonces.has(nonce)) return { ok: false, detail: "Nonce already used." };
  usedNonces.set(nonce, exp);
  const cache = await sharedCache();
  if (cache) {
    try {
      if (await cache.get(`nonce:${nonce}`)) return { ok: false, detail: "Nonce already used." };
      await cache.set(`nonce:${nonce}`, 1, { ttl: Math.max(60, Math.ceil((exp - Date.now()) / 1000) + 60), name: "nonce" });
    } catch {
      // Memory still holds it for this instance.
    }
  }
  const now = Date.now();
  if (usedNonces.size > 5000) for (const [k, v] of usedNonces) if (v < now) usedNonces.delete(k);
  return { ok: true };
}

const MIRROR = "https://testnet.mirrornode.hedera.com/api/v1";

/** Count topic messages of one schema in the last `windowSec`. Durable across instances. */
export async function countRecentTopicSchema(topicId: string, schema: string, windowSec = 86400): Promise<number | null> {
  const since = (Date.now() / 1000 - windowSec).toFixed(0);
  let url: string | null = `${MIRROR}/topics/${topicId}/messages?timestamp=gte:${since}&limit=100&order=desc`;
  let count = 0;
  let pages = 0;
  try {
    while (url && pages < 5) {
      const res = await fetch(url);
      if (!res.ok) return null;
      const body = (await res.json()) as { messages?: { message: string }[]; links?: { next?: string | null } };
      for (const m of body.messages ?? []) {
        const text = Buffer.from(m.message, "base64").toString("utf8");
        if (text.startsWith(`{"v":"${schema}"`)) count += 1;
      }
      url = body.links?.next ? `https://testnet.mirrornode.hedera.com${body.links.next}` : null;
      pages += 1;
    }
    return count;
  } catch {
    return null;
  }
}

/** Count successful contract calls in the last `windowSec` (for example, faucet claims). */
export async function countRecentContractCalls(contractId: string, windowSec = 86400): Promise<number | null> {
  const since = (Date.now() / 1000 - windowSec).toFixed(0);
  try {
    const res = await fetch(`${MIRROR}/contracts/${contractId}/results?timestamp=gte:${since}&limit=100`);
    if (!res.ok) return null;
    const body = (await res.json()) as { results?: { result?: string; error_message?: string | null }[] };
    return (body.results ?? []).filter((r) => !r.error_message).length;
  } catch {
    return null;
  }
}
