/**
 * Midnight desk statement and seal payload. Midnight only.
 * Browser and server both use this file, so the statement a person sees is the one the server checks.
 * Imports nothing from Starknet, Hedera, the shared rail, or the shared Action Guard seat code.
 */
import { sha256, sha384 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";

export const MIDNIGHT_STATEMENT_DOMAIN = "qvitrn/midnight-seal@2";
export const MIDNIGHT_SIGN_DOMAIN = "qvitrn/midnight-seal-sign@2|";
export const MIDNIGHT_PAYLOAD_MAX = 2048;
export const MIDNIGHT_NETWORK = "preview";

/** Seals that record an Action Guard decision. They need real evidence. */
export const DESK_KINDS = ["classic", "new", "both", "hybrid", "everything", "commit", "pull-request", "merge-allowed", "on-chain"];
/** Public anchors of a page digest. They make no policy claim. */
export const PUBLIC_KINDS = ["public", "swap"];
export const APPROVAL_KINDS = ["commit", "pull-request", "merge-allowed"];
export const DESK_DECISIONS = ["PROPOSED", "HELD", "DENIED", "APPROVED", "MOCK_STAGED"];

const FIELD_ORDER = ["deskId", "kind", "label", "repository", "decision", "head", "evidenceDigest", "nonce"];
const te = new TextEncoder();

/** @param {unknown} value */
function text(value) {
  return typeof value === "string" ? value : value == null ? "" : String(value);
}

/** @param {unknown} value @param {number} max */
function printable(value, max) {
  const out = text(value).trim();
  if (out.length > max) return null;
  // No control characters. Length-prefixing already prevents field confusion; this keeps the JSON readable.
  if (/[\u0000-\u001f\u007f]/.test(out)) return null;
  return out;
}

/**
 * Validate and normalize the fields a Midnight seal commits to.
 * @param {Record<string, unknown>} input
 * @returns {{ ok: true, fields: Record<string, string> } | { ok: false, status: number, detail: string }}
 */
export function normalizeSealFields(input) {
  const raw = input && typeof input === "object" ? input : {};
  const kind = text(raw.kind).trim();
  const desk = DESK_KINDS.includes(kind);
  if (!desk && !PUBLIC_KINDS.includes(kind)) return { ok: false, status: 400, detail: "Unknown Midnight seal kind. Nothing was sent." };
  const deskId = printable(raw.deskId || (desk ? "" : "public"), 120);
  if (!deskId || !/^[A-Za-z0-9._~/:@-]{1,120}$/.test(deskId)) return { ok: false, status: 400, detail: "A Midnight seal needs a desk id. Nothing was sent." };
  const label = printable(raw.label || kind, 80);
  if (label == null || !label) return { ok: false, status: 400, detail: "Label must be 1 to 80 printable characters. Nothing was sent." };
  const nonce = text(raw.nonce).trim().toLowerCase();
  if (!/^[0-9a-f]{32}$/.test(nonce)) return { ok: false, status: 400, detail: "Nonce must be 16 random bytes in hex. Nothing was sent." };
  const evidenceDigest = text(raw.evidenceDigest).trim().toLowerCase();
  if (desk) {
    const repository = printable(raw.repository, 140);
    if (!repository || !/^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/.test(repository)) {
      return { ok: false, status: 422, detail: "This desk has no repository evidence yet. Read or analyze a repository first. No seal was made." };
    }
    if (!/^sha384:[0-9a-f]{96}$/.test(evidenceDigest)) {
      return { ok: false, status: 422, detail: "This desk has no analysis or evidence digest. A policy seal for an empty desk is refused. Nothing was sent." };
    }
    const decision = text(raw.decision).trim().toUpperCase();
    if (!DESK_DECISIONS.includes(decision)) {
      return { ok: false, status: 422, detail: "The decision did not come from an analysis. Nothing was sent." };
    }
    if (APPROVAL_KINDS.includes(kind) && (decision === "DENIED" || decision === "MOCK_STAGED")) {
      return { ok: false, status: 422, detail: `A ${decision} report cannot be approved. Nothing was sent.` };
    }
    if (kind === "merge-allowed" && decision === "HELD") {
      return { ok: false, status: 422, detail: "Merge allowance refused while the report is HELD. Nothing was sent." };
    }
    const head = text(raw.head).trim().toLowerCase();
    if (head && !/^[0-9a-f]{7,64}$/.test(head)) return { ok: false, status: 400, detail: "Head must be a commit id. Nothing was sent." };
    return { ok: true, fields: { deskId, kind, label, repository, decision, head, evidenceDigest, nonce } };
  }
  if (!/^(sha384:)?([0-9a-f]{64}|[0-9a-f]{96})$/.test(evidenceDigest)) {
    return { ok: false, status: 400, detail: "A public Midnight anchor needs the page digest. Nothing was sent." };
  }
  if (text(raw.decision).trim() || text(raw.repository).trim()) {
    return { ok: false, status: 400, detail: "A public anchor does not carry a policy decision. Nothing was sent." };
  }
  return { ok: true, fields: { deskId, kind, label, repository: "", decision: "", head: "", evidenceDigest, nonce } };
}

/** @param {number} n */
function u32(n) {
  return new Uint8Array([(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);
}

/**
 * 32-byte statement: SHA-256 of the domain, then each field as a 4-byte length and its UTF-8 bytes.
 * @param {Record<string, string>} fields normalized fields
 * @returns {string} 64 lowercase hex characters
 */
export function midnightSealStatement(fields) {
  const parts = [te.encode(MIDNIGHT_STATEMENT_DOMAIN)];
  for (const key of FIELD_ORDER) {
    const bytes = te.encode(text(fields[key]));
    parts.push(u32(bytes.length), bytes);
  }
  const size = parts.reduce((n, p) => n + p.length, 0);
  const all = new Uint8Array(size);
  let at = 0;
  for (const p of parts) { all.set(p, at); at += p.length; }
  return bytesToHex(sha256(all));
}

/** @param {unknown} value */
export function isStatementHex(value) {
  return typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
}

/** Bytes both PQ signatures cover. */
/** @param {string} statement */
export function midnightSignBytes(statement) {
  if (!isStatementHex(statement)) throw new Error("The statement must be exactly 32 bytes of lowercase hex.");
  return te.encode(`${MIDNIGHT_SIGN_DOMAIN}${statement}`);
}

/** @param {Uint8Array} bytes */
export function sha256Hex(bytes) {
  return bytesToHex(sha256(bytes));
}

/** @param {Uint8Array} bytes */
export function sha384Hex(bytes) {
  return bytesToHex(sha384(bytes));
}

/**
 * The exact JSON that becomes the contract state. Key order is fixed.
 * @param {Record<string, string>} fields
 * @param {string} statement
 * @param {{ mlDsa87: { key: string, sig: string }, slhDsa: { key: string, sig: string } }} pq fingerprints of the public keys (SHA-256) and digests of the signatures (SHA-384)
 */
export function buildMidnightPayload(fields, statement, pq) {
  return JSON.stringify({
    v: MIDNIGHT_STATEMENT_DOMAIN,
    chain: "midnight",
    network: MIDNIGHT_NETWORK,
    statement,
    deskId: fields.deskId,
    kind: fields.kind,
    label: fields.label,
    repository: fields.repository,
    decision: fields.decision,
    head: fields.head,
    evidenceDigest: fields.evidenceDigest,
    nonce: fields.nonce,
    pq: {
      mlDsa87: { key: pq.mlDsa87.key, sig: pq.mlDsa87.sig },
      slhDsa: { key: pq.slhDsa.key, sig: pq.slhDsa.sig },
    },
    signedBefore: "submit",
  });
}

/**
 * Check a payload before it is deployed: size, shape, network, and that the statement in it is the
 * statement of its own fields and the one that was asked for.
 * @param {string} payload
 * @param {string} statement
 * @returns {{ ok: true, fields: Record<string, string>, pq: { mlDsa87: { key: string, sig: string }, slhDsa: { key: string, sig: string } } } | { ok: false, detail: string }}
 */
export function checkMidnightPayload(payload, statement) {
  if (typeof payload !== "string" || !payload) return { ok: false, detail: "No seal payload." };
  if (te.encode(payload).length > MIDNIGHT_PAYLOAD_MAX) return { ok: false, detail: `The seal payload is over ${MIDNIGHT_PAYLOAD_MAX} bytes.` };
  if (!isStatementHex(statement)) return { ok: false, detail: "The statement must be exactly 32 bytes." };
  let body;
  try { body = JSON.parse(payload); } catch { return { ok: false, detail: "The seal payload is not JSON." }; }
  if (!body || body.v !== MIDNIGHT_STATEMENT_DOMAIN || body.chain !== "midnight" || body.network !== MIDNIGHT_NETWORK) {
    return { ok: false, detail: "The seal payload is not a Midnight Preview seal." };
  }
  if (body.statement !== statement) return { ok: false, detail: "The payload names a different statement." };
  const normalized = normalizeSealFields(body);
  if (!normalized.ok) return { ok: false, detail: normalized.detail };
  if (midnightSealStatement(normalized.fields) !== statement) return { ok: false, detail: "The payload fields do not hash to the statement." };
  const pq = body.pq;
  const hex = (/** @type {unknown} */ v, /** @type {number} */ n) => typeof v === "string" && new RegExp(`^[0-9a-f]{${n}}$`).test(v);
  if (!pq || !hex(pq.mlDsa87?.key, 64) || !hex(pq.slhDsa?.key, 64) || !hex(pq.mlDsa87?.sig, 96) || !hex(pq.slhDsa?.sig, 96)) {
    return { ok: false, detail: "The payload does not carry both signature digests." };
  }
  if (buildMidnightPayload(normalized.fields, statement, pq) !== payload) return { ok: false, detail: "The payload is not in canonical form." };
  return { ok: true, fields: normalized.fields, pq };
}
