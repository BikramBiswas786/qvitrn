/**
 * POST /api/action-guard/hedera — the only way an Action Guard operation writes the Hedera topic.
 * TESTNET ONLY. Person 3 (Hedera) seat.
 *
 * approve-report, anchor-evidence and anchor-public run here, behind this seat's own session
 * (qv_hedera_session, signed by an allowed Hedera account), writer list, one-time nonce and
 * durable quotas. The seat is decided here on the server: whatever seat or chain the body
 * names is replaced with Hedera. The topic message is signed by this seat's own signer.
 * The shared /api/action-guard route has no writer and refuses these writes.
 */
import { handleActionGuard } from "../../http.mjs";
import { ENV, HEDERA_CHAIN, HEDERA_SEAT, LIVE_CONFIRM, seatWriters } from "./config.mjs";
import { checkHederaWrite } from "./gate.mjs";
import { submitSeatTopicMessage } from "./signer.server";
import {
  hederaClientIp,
  hederaJson,
  hederaOperatorBalance,
  hederaSameOrigin,
  hederaSessionFrom,
  hederaStore,
  hederaStrict,
} from "./runtime.server";

export const HEDERA_ACTION_GUARD_OPS = Object.freeze(["approve-report", "anchor-evidence", "anchor-public"]);

export async function handleHederaActionGuard(request: Request): Promise<Response> {
  if (request.method !== "POST") return hederaJson({ ok: false, detail: "Use POST." }, 405);
  if (!hederaSameOrigin(request)) return hederaJson({ ok: false, detail: "This request did not come from this site." }, 403);
  const raw = await request.text();
  if (raw.length > 1_000_000) return hederaJson({ ok: false, detail: "Body is too large." }, 413);
  let body: Record<string, unknown>;
  try {
    body = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
  } catch {
    return hederaJson({ ok: false, detail: "JSON body required." }, 400);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) return hederaJson({ ok: false, detail: "JSON object required." }, 400);
  const op = String(body.op || "");
  if (!HEDERA_ACTION_GUARD_OPS.includes(op)) {
    return hederaJson({ ok: false, detail: "This route carries only the Action Guard operations that write the Hedera topic." }, 400);
  }
  const session = hederaSessionFrom(request);
  if (!session) {
    return hederaJson({ ok: false, chain: HEDERA_CHAIN, code: "session", detail: "Hedera topic writes need a Hedera owner session: sign the challenge with an allowed Hedera testnet account. Nothing was written." }, 401);
  }
  if (!seatWriters().includes(session.account)) {
    return hederaJson({ ok: false, chain: HEDERA_CHAIN, code: "writer", detail: "This Hedera account is not on the live-write list. Nothing was written." }, 403);
  }
  const nonce = String(body.hederaNonce || "");
  const ip = hederaClientIp(request);

  const writer = {
    account: session.account,
    async authorize() {
      const gate = await checkHederaWrite(
        { sameOrigin: true, body: { chain: HEDERA_CHAIN, seat: HEDERA_SEAT, amount: 1, confirm: LIVE_CONFIRM, nonce }, session, ip },
        { store: await hederaStore(), production: hederaStrict(), operatorBalance: hederaOperatorBalance },
      );
      return gate.ok ? { ok: true as const } : { ok: false as const, status: gate.status, detail: gate.detail };
    },
    async writeTopic(note: Record<string, unknown>) {
      const sent = await submitSeatTopicMessage(JSON.stringify({ ...note, by: session.account, nonce }));
      if (!sent.ok) {
        console.error("[hedera-seat] action guard topic write refused:", sent.detail.slice(0, 200));
        throw Object.assign(new Error(sent.detail.includes(ENV.operatorKey) ? "The Hedera seat signer is not configured. Nothing was written." : "The Hedera testnet did not accept this topic message. Nothing else was changed."), { status: 502 });
      }
      return { sequence: sent.sequence ?? "", tx: sent.tx };
    },
  };

  // The seat is server-derived: the body's seat and chain are replaced, and the nonce is not forwarded.
  const forwarded: Record<string, unknown> = { ...body, seat: HEDERA_CHAIN, chain: HEDERA_CHAIN };
  delete forwarded.hederaNonce;
  const headers = new Headers(request.headers);
  headers.delete("content-length");
  headers.set("content-type", "application/json");
  const inner = new Request(request.url, { method: "POST", headers, body: JSON.stringify(forwarded) });
  return handleActionGuard(inner, { hedera: writer });
}
