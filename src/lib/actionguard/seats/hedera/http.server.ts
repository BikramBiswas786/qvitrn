/**
 * Hedera testnet rail for the Person 3 desk only.
 * This module must not import Midnight or Starknet signers.
 */
import { verifyAccountSignature } from "./account-sig.mjs";
import { railWriters } from "./config.mjs";
import { checkHederaWrite } from "./gate.mjs";
import { HEDERA_SESSION_TTL_MS, issueChallenge, issueSession, openChallenge, sessionCookie } from "./session.mjs";
import { anchorHedera } from "./anchor.server";
import {
  hederaClientIp,
  hederaJson,
  hederaOperatorBalance,
  hederaPublicOrigin,
  hederaSameOrigin,
  hederaSessionFrom,
  hederaSessionKey,
  hederaStore,
  hederaStrict,
} from "./runtime.server";

type HederaBody = {
  chain?: string;
  seat?: string;
  kind?: string;
  label?: string;
  digest?: string;
  amount?: number;
  confirm?: string;
  dryRun?: boolean;
  nonce?: string;
};

/** Gate one Hedera write for this request. Used by /api/rail/hedera and by the Hedera leg of the shared bridge. */
export async function gateHederaRequest(request: Request, body: HederaBody, opts: { nonceKey?: string } = {}) {
  return checkHederaWrite(
    {
      sameOrigin: hederaSameOrigin(request),
      body,
      session: hederaSessionFrom(request),
      ip: hederaClientIp(request),
      nonceKey: opts.nonceKey,
    },
    { store: await hederaStore(), production: hederaStrict(), operatorBalance: hederaOperatorBalance },
  );
}

export async function handleHederaRail(request: Request) {
  let body: HederaBody;
  try {
    body = (await request.json()) as HederaBody;
  } catch {
    return hederaJson({ ok: false, chain: "hedera", detail: "The request was not JSON." }, 400);
  }
  const digest = String(body.digest || "").toLowerCase();
  if (!/^[0-9a-f]{64,96}$/.test(digest)) return hederaJson({ ok: false, chain: "hedera", detail: "The digest must be hex." }, 400);
  const gate = await gateHederaRequest(request, body);
  if (!gate.ok) return hederaJson({ ok: false, chain: "hedera", seat: "3", code: gate.code, dryRun: gate.status === 401 ? true : undefined, detail: gate.detail }, gate.status);
  const kind = String(body.kind || "anchor").slice(0, 40);
  const label = String(body.label || kind).slice(0, 80);
  try {
    const result = await anchorHedera({ kind, seat: "3", digest, label, units: BigInt(gate.units), live: gate.live, nonce: gate.nonce, writer: gate.account });
    return hederaJson(result);
  } catch (error) {
    console.error("[hedera-rail] write failed:", error instanceof Error ? error.message.slice(0, 300) : "unknown");
    return hederaJson({ ok: false, chain: "hedera", kind, seat: "3", digest, detail: "The Hedera testnet did not accept this write. Nothing else was changed." }, 502);
  }
}

/**
 * GET  /api/rail/hedera/session            -> session status
 * GET  /api/rail/hedera/session?account=ID -> a challenge to sign (personal_sign)
 * POST /api/rail/hedera/session {account, challenge, signature} -> HttpOnly session cookie
 */
export async function handleHederaSession(request: Request) {
  const site = new URL(hederaPublicOrigin(request)).host;
  const key = hederaSessionKey();
  if (request.method === "GET") {
    const account = new URL(request.url).searchParams.get("account") || "";
    if (!account) {
      const session = hederaSessionFrom(request);
      return hederaJson({ ok: true, chain: "hedera", seat: "3", active: Boolean(session), account: session?.account || "", expires: session ? new Date(session.exp).toISOString() : null });
    }
    if (!key) return hederaJson({ ok: false, detail: "HEDERA_RAIL_SESSION_KEY (or ACTION_GUARD_COOKIE_KEY) is not set. Live Hedera sessions are off." }, 503);
    if (!railWriters().includes(account)) return hederaJson({ ok: false, detail: "This Hedera account is not on the live-write list." }, 403);
    const issued = issueChallenge({ account, site, key });
    if (!issued.ok) return hederaJson({ ok: false, detail: issued.detail }, 400);
    return hederaJson({ ok: true, chain: "hedera", account, challenge: issued.challenge, message: issued.message, expires: new Date(issued.exp!).toISOString() });
  }
  if (request.method !== "POST") return hederaJson({ ok: false, detail: "Use GET or POST." }, 405);
  if (!hederaSameOrigin(request)) return hederaJson({ ok: false, detail: "This request did not come from this site." }, 403);
  if (!key) return hederaJson({ ok: false, detail: "HEDERA_RAIL_SESSION_KEY (or ACTION_GUARD_COOKIE_KEY) is not set. Live Hedera sessions are off." }, 503);
  let body: { account?: string; challenge?: string; signature?: string };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return hederaJson({ ok: false, detail: "The request was not JSON." }, 400);
  }
  const opened = openChallenge(body.challenge, { key, site });
  if (!opened || opened.account !== body.account) return hederaJson({ ok: false, detail: "The challenge is missing, expired, or for another account. Ask for a new one." }, 400);
  if (!railWriters().includes(opened.account)) return hederaJson({ ok: false, detail: "This Hedera account is not on the live-write list." }, 403);
  const signed = await verifyAccountSignature({ accountId: opened.account, message: opened.message, signatureHex: String(body.signature || "") });
  if (!signed.ok) return hederaJson({ ok: false, detail: signed.detail }, 401);
  try {
    const store = await hederaStore();
    if (hederaStrict() && !store.durable) {
      return hederaJson({ ok: false, detail: "The durable Hedera write store (DATABASE_URL) is not configured. Live Hedera sessions are off." }, 503);
    }
    if (!(await store.claimOnce(`challenge:${opened.nonce}`, 10 * 60 * 1000))) {
      return hederaJson({ ok: false, detail: "This challenge was already used. Ask for a new one." }, 409);
    }
  } catch {
    return hederaJson({ ok: false, detail: "The Hedera write store did not answer." }, 503);
  }
  const session = issueSession({ account: opened.account, key });
  const cookie = sessionCookie(session.token, { secure: hederaPublicOrigin(request).startsWith("https:"), maxAgeSec: Math.floor(HEDERA_SESSION_TTL_MS / 1000) });
  return hederaJson(
    { ok: true, chain: "hedera", seat: "3", account: opened.account, expires: new Date(session.exp).toISOString(), detail: "A Hedera live-write session is open for 15 minutes. It does not authorize any other chain." },
    200,
    [cookie],
  );
}
