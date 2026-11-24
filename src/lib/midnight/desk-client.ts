/**
 * Browser client for the Midnight desk. Midnight only: it calls /api/rail/midnight and nothing else.
 * No browser-wallet fallback and no fee cursor in browser storage. A failure is reported, not retried elsewhere.
 */
import { bytesToHex, randomBytes } from "@noble/hashes/utils.js";
import { midnightSealStatement, normalizeSealFields } from "./desk-statement.mjs";

export type MidnightSealInput = {
  deskId: string;
  kind: string;
  label: string;
  repository?: string;
  decision?: string;
  head?: string;
  evidenceDigest?: string;
};

export type MidnightSealResult = {
  ok: boolean;
  status: number;
  dryRun?: boolean;
  pending?: boolean;
  unresolved?: boolean;
  replay?: boolean;
  notSubmitted?: boolean;
  tx?: string;
  url?: string;
  block?: number;
  address?: string;
  statement: string;
  payload?: string;
  signatures?: { mlDsa87: string; slhDsa: string };
  keys?: { mlDsa87: { fingerprint: string }; slhDsa: { fingerprint: string } };
  detail: string;
};

const HEADERS = { "content-type": "application/json", "x-midnight-desk": "1" };

async function call(path: string, body: unknown, signal?: AbortSignal): Promise<{ status: number; body: Record<string, any> }> {
  const sent = await fetch(path, { method: "POST", headers: HEADERS, credentials: "same-origin", body: JSON.stringify(body), signal });
  const parsed = (await sent.json().catch(() => ({}))) as Record<string, any>;
  return { status: sent.status, body: parsed };
}

/** Statement the server will check, computed here so the page shows the same 32 bytes. */
export function midnightStatementFor(input: MidnightSealInput & { nonce: string }) {
  const normalized = normalizeSealFields(input);
  if (!normalized.ok) return { ok: false as const, detail: normalized.detail };
  return { ok: true as const, fields: normalized.fields, statement: midnightSealStatement(normalized.fields) };
}

/**
 * Seal on Midnight Preview through the Midnight desk only.
 * A caller that passes `nonce` can reconcile that same request. This function never retries.
 * @param live false asks for a signed dry run; true deploys after a Midnight session is issued.
 */
export async function sealOnMidnight(input: MidnightSealInput, live = true, opts?: { nonce?: string; timeoutMs?: number }): Promise<MidnightSealResult> {
  const nonce = opts?.nonce && /^[0-9a-f]{32}$/.test(opts.nonce) ? opts.nonce : bytesToHex(randomBytes(16));
  const built = midnightStatementFor({ ...input, nonce });
  if (!built.ok) return { ok: false, status: 0, statement: "", detail: built.detail };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts?.timeoutMs ?? 180_000);
  let posted = false;
  try {
    if (live) {
      const session = await call("/api/rail/midnight/session", { deskId: built.fields.deskId, chain: "midnight", seat: "1" }, controller.signal);
      if (session.status !== 200 || session.body.ok === false) {
        return { ok: false, status: session.status, statement: built.statement, detail: String(session.body.detail || "No Midnight session. Nothing was sent.") };
      }
    }
    posted = true;
    const sent = await call("/api/rail/midnight", {
      chain: "midnight",
      seat: "1",
      fields: built.fields,
      statement: built.statement,
      confirm: live ? "midnight-preview-move" : undefined,
      dryRun: !live,
    }, controller.signal);
    const body = sent.body;
    return {
      ok: sent.status === 200 && body.ok === true,
      status: sent.status,
      dryRun: body.dryRun,
      pending: body.pending,
      unresolved: body.unresolved,
      replay: body.replay,
      notSubmitted: body.notSubmitted,
      tx: body.tx,
      url: body.url,
      block: body.block,
      address: body.address,
      statement: String(body.statement || built.statement),
      payload: body.payload,
      signatures: body.signatures,
      keys: body.keys,
      detail: String(body.detail || `Midnight answered HTTP ${sent.status}.`),
    };
  } catch (cause) {
    const aborted = cause instanceof Error && cause.name === "AbortError";
    if (!posted) {
      return { ok: false, status: 0, statement: built.statement, detail: aborted ? "Stopped before the seal was sent. Nothing was submitted." : "The desk was not reached. Nothing was submitted." };
    }
    return { ok: false, status: 0, pending: true, unresolved: true, statement: built.statement, detail: "The desk did not return a receipt in time. This request was not sent again. The outcome is unknown." };
  } finally {
    clearTimeout(timer);
  }
}

/** Read a stored receipt for one nonce. This does not submit. */
export async function checkMidnightReceipt(nonce: string) {
  const sent = await call("/api/rail/midnight", { op: "status", nonce, chain: "midnight", seat: "1" });
  const body = sent.body;
  return {
    ok: sent.status === 200 && body.ok === true && Boolean(body.tx),
    status: sent.status,
    tx: body.tx as string | undefined,
    url: body.url as string | undefined,
    block: body.block as number | undefined,
    address: body.address as string | undefined,
    statement: String(body.statement || ""),
    detail: String(body.detail || `HTTP ${sent.status}`),
  };
}
export async function verifyMidnightSeal(statement: string, signatures: { mlDsa87: string; slhDsa: string }, payload?: string) {
  const sent = await call("/api/rail/midnight/verify", { statement, signatures, payload });
  return { ok: sent.status === 200 && sent.body.ok === true, detail: String(sent.body.detail || `HTTP ${sent.status}`) };
}
