import { asChain, asSeatId } from "./ids.mjs";
import { cookieKeyMissingInProduction, isLiveRequested, rejectMismatchedSeat } from "./guard.mjs";

type RailChain = "midnight" | "starknet" | "hedera";
import { railSessionCookie, RAIL_COOKIE_PATH } from "./cookies.mjs";
import { cookieHeader, openPayload, readCookie, sealPayload, tokenStorageMode } from "../session.mjs";
import { consumeRailQuota } from "./limit.server";

export type RailBody = {
  action?: string;
  op?: string;
  chain?: string;
  seat?: string;
  kind?: string;
  label?: string;
  digest?: string;
  amount?: number;
  confirm?: string;
  dryRun?: boolean;
  payload?: string;
  dustSnapshot?: string;
  signature?: string;
  publicKey?: string;
  nonce?: string;
  source?: string;
  dest?: string;
  expiry?: number;
  deskId?: string;
};

export type GateOk = {
  ok: true;
  live: boolean;
  chain: RailChain;
  seat: string;
  ip: string;
  deskId: string;
  cookies: string[];
  units: number;
};

function json(body: unknown, status = 200, cookies: string[] = []) {
  const headers = new Headers({ "content-type": "application/json", "cache-control": "no-store" });
  for (const cookie of cookies) headers.append("set-cookie", cookie);
  return new Response(JSON.stringify(body), { status, headers });
}

export function publicOrigin(request: Request) {
  const forwardedHost = request.headers.get("x-forwarded-host");
  const host = (forwardedHost ? forwardedHost.split(",")[0].trim() : "") || request.headers.get("host") || new URL(request.url).host;
  const forwardedProto = request.headers.get("x-forwarded-proto");
  const proto = (forwardedProto ? forwardedProto.split(",")[0].trim() : "") || new URL(request.url).protocol.replace(":", "");
  return `${proto}://${host}`;
}

export function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  try {
    return new URL(origin).host === new URL(publicOrigin(request)).host;
  } catch {
    return false;
  }
}

export function clientIp(request: Request) {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "unknown";
}

export function rawUnits(amount: number | undefined) {
  const n = Math.trunc(Number(amount ?? 1));
  if (!Number.isInteger(n) || n < 1 || n > 100) throw new Error("Amount must be a whole number from 1 to 100 raw units.");
  return BigInt(n);
}

function sessionFrom(request: Request, chain: RailChain) {
  const name = railSessionCookie(chain);
  const raw = readCookie(request.headers.get("cookie") ?? "", name);
  const payload = openPayload(raw);
  if (!payload?.exp || payload.exp <= Date.now()) return null;
  if (asChain(payload.chain || payload.seat) !== chain) return null;
  return payload as { chain: string; seat: string; deskId?: string; exp: number };
}

export function issueRailSession(request: Request, chain: RailChain, deskId = "") {
  if (cookieKeyMissingInProduction()) {
    return { ok: false as const, response: json({ ok: false, detail: "ACTION_GUARD_COOKIE_KEY is not set. This production deployment will not store a write session in the clear." }, 503) };
  }
  const secure = publicOrigin(request).startsWith("https:");
  const seat = asSeatId(chain);
  const sealed = sealPayload({ chain, seat, deskId: deskId || "", exp: Date.now() + 15 * 60 * 1000 });
  const cookie = cookieHeader(railSessionCookie(chain), sealed, { maxAge: 15 * 60, path: RAIL_COOKIE_PATH, secure });
  return {
    ok: true as const,
    cookie,
    body: { ok: true, chain, seat, deskId: deskId || "", tokenStorage: tokenStorageMode(), detail: `A ${chain} write session is stored for this browser. It does not authorize another chain.` },
  };
}

export async function gateChainWrite(request: Request, expected: RailChain, body: RailBody): Promise<{ ok: true; gate: GateOk } | { ok: false; response: Response }> {
  if (!sameOrigin(request)) {
    return { ok: false, response: json({ ok: false, chain: expected, detail: "This request did not come from this site." }, 403) };
  }
  if (cookieKeyMissingInProduction() && isLiveRequested(body)) {
    return { ok: false, response: json({ ok: false, chain: expected, detail: "ACTION_GUARD_COOKIE_KEY is not set. Live writes are refused on production." }, 503) };
  }
  const mismatch = rejectMismatchedSeat(expected, body);
  if (mismatch) {
    return { ok: false, response: json({ ok: false, chain: expected, detail: mismatch.detail }, mismatch.status) };
  }
  let units: bigint;
  try {
    units = rawUnits(body.amount);
  } catch (error) {
    return { ok: false, response: json({ ok: false, chain: expected, detail: error instanceof Error ? error.message : "Amount refused." }, 400) };
  }
  const live = isLiveRequested(body);
  const session = sessionFrom(request, expected);
  if (live && !session) {
    return { ok: false, response: json({ ok: false, chain: expected, dryRun: true, detail: "Live writes on this desk need a write session for this chain. Nothing was submitted." }, 401) };
  }
  if (live) {
    const quota = await consumeRailQuota(expected, clientIp(request), Number(units));
    if (!quota.ok) return { ok: false, response: json({ ok: false, chain: expected, detail: quota.detail }, 429) };
  }
  return {
    ok: true,
    gate: {
      ok: true,
      live,
      chain: expected,
      seat: asSeatId(expected),
      ip: clientIp(request),
      deskId: String(body.deskId || session?.deskId || ""),
      cookies: [],
      units: Number(units),
    },
  };
}

export { json as railJson };

export { cookieKeyMissingInProduction, isLiveRequested, rejectMismatchedSeat } from "./guard.mjs";
