/**
 * Browser side of the Hedera seat (Person 3) rail. TESTNET ONLY.
 * Live writes need a Hedera owner session: the connected Hedera wallet signs a
 * one-time challenge (personal_sign). Never touches the Midnight or Starknet rails.
 */
import { HEDERA_ENDPOINTS, HEDERA_SEAT, LIVE_CONFIRM } from "./config.mjs";
export type HederaRailResult = {
  ok: boolean;
  chain: string;
  kind?: string;
  seat?: string;
  digest?: string;
  detail: string;
  tx?: string;
  url?: string;
  dryRun?: boolean;
  sequence?: string;
  topicId?: string;
  code?: string;
};

function freshNonce() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function readJson<T>(response: Response): Promise<T> {
  return (await response.json().catch(() => ({}))) as T;
}

/** Open (or reuse) a Hedera live-write session for the connected Hedera account. */
export async function ensureHederaSession(): Promise<{ ok: boolean; detail: string; account?: string }> {
  const status = await readJson<{ active?: boolean; account?: string }>(await fetch(HEDERA_ENDPOINTS.session, { credentials: "same-origin" }));
  if (status.active) return { ok: true, detail: "Hedera session open.", account: status.account };
  const { readAccount, signPayment } = await import("@/lib/qvitrn/wallet");
  const account = readAccount();
  if (!account) return { ok: false, detail: "Connect a Hedera testnet wallet first. Live Hedera writes are signed by an allowed account." };
  const asked = await fetch(`${HEDERA_ENDPOINTS.session}?account=${encodeURIComponent(account)}`, { credentials: "same-origin" });
  const challenge = await readJson<{ ok?: boolean; challenge?: string; message?: string; detail?: string }>(asked);
  if (!asked.ok || !challenge.ok || !challenge.challenge || !challenge.message) {
    return { ok: false, detail: challenge.detail || "The Hedera desk did not issue a challenge." };
  }
  const signature = await signPayment(challenge.message);
  if (!signature) return { ok: false, detail: "The wallet did not sign the Hedera session challenge. Nothing was submitted." };
  const opened = await fetch(HEDERA_ENDPOINTS.session, {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ account, challenge: challenge.challenge, signature }),
  });
  const body = await readJson<{ ok?: boolean; detail?: string }>(opened);
  if (!opened.ok || !body.ok) return { ok: false, detail: body.detail || "The Hedera session was refused." };
  return { ok: true, detail: body.detail || "Hedera session open.", account };
}

/** One Hedera write (or dry run). Never falls back to another chain. */
export async function submitHederaRail(input: Record<string, unknown>, live = true): Promise<HederaRailResult> {
  if (live) {
    const session = await ensureHederaSession();
    if (!session.ok) return { ok: false, chain: "hedera", seat: HEDERA_SEAT, dryRun: true, detail: session.detail };
  }
  const sent = await fetch(HEDERA_ENDPOINTS.anchor, {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      ...input,
      chain: "hedera",
      seat: HEDERA_SEAT,
      confirm: live ? LIVE_CONFIRM : undefined,
      dryRun: !live,
      nonce: live ? freshNonce() : undefined,
    }),
  });
  const body = await readJson<HederaRailResult>(sent);
  if (!body.detail) body.detail = "The Hedera rail did not answer.";
  body.chain = "hedera";
  return body;
}

/**
 * Action Guard operations that write the Hedera topic (approve-report, anchor-evidence, anchor-public).
 * They go to this seat's own route with a Hedera session; the server decides the seat, not this body.
 */
export async function postHederaActionGuard(payload: Record<string, unknown>): Promise<Record<string, unknown>> {
  const session = await ensureHederaSession();
  if (!session.ok) return { ok: false, chain: "hedera", detail: session.detail };
  const sent = await fetch(HEDERA_ENDPOINTS.actionGuard, {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...payload, hederaNonce: freshNonce() }),
  });
  const body = await readJson<Record<string, unknown>>(sent);
  if (!sent.ok && !body.detail) body.detail = "The Hedera Action Guard route refused this request.";
  return { ...body, httpStatus: sent.status };
}
