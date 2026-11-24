/**
 * HTTP handlers for the Midnight desk: POST /api/rail/midnight (seal), GET /api/rail/midnight (keys), POST /api/rail/midnight/session, POST /api/rail/midnight/verify.
 * Midnight only. Imports nothing from Starknet, Hedera, the shared rail, or the shared seat code.
 * Dependencies (database, chain submit) are passed in so tests never touch a chain.
 */
import { midnightIsProduction, midnightPqSeeds, midnightSessionKey } from "./desk-config.mjs";
import { midnightDeskKeys, midnightPublicKeys, signMidnightStatement, verifyMidnightStatement } from "./desk-keys.mjs";
import { takeMidnightWrite, useMidnightNonce, rememberMidnightReceipt, readMidnightReceipt, releaseMidnightNonce } from "./desk-limit.mjs";
import {
  MIDNIGHT_COOKIE_PATH,
  MIDNIGHT_HEADER,
  MIDNIGHT_SESSION_COOKIE,
  MIDNIGHT_SESSION_MS,
  issueMidnightSession,
  midnightCookieHeader,
  openMidnightSession,
  readCookieValue,
} from "./desk-session.mjs";
import {
  buildMidnightPayload,
  checkMidnightPayload,
  isStatementHex,
  midnightSealStatement,
  normalizeSealFields,
} from "./desk-statement.mjs";

export const MIDNIGHT_LIVE_CONFIRM = "midnight-preview-move";
const BODY_MAX = 16_384;
const VERIFY_BODY_MAX = 131_072;

/**
 * @typedef {{
 *   env?: Record<string, string | undefined>,
 *   sql?: () => Promise<{ query: (text: string, params?: unknown[]) => Promise<any[]> } | null>,
 *   submit?: (payload: string) => Promise<{ ok: boolean, hash?: string, detail: string, pending?: boolean, block?: number, address?: string }>,
 *   now?: () => number,
 * }} MidnightDeps
 */

/** @type {ReturnType<typeof midnightDeskKeys> | null} */
let cachedKeys = null;
let cachedFor = "";

/** @param {Record<string, unknown>} body @param {number} [status] @param {string[]} [cookies] */
function json(body, status = 200, cookies = /** @type {string[]} */ ([])) {
  const headers = new Headers({ "content-type": "application/json", "cache-control": "no-store" });
  for (const cookie of cookies) headers.append("set-cookie", cookie);
  return new Response(JSON.stringify({ chain: "midnight", network: "preview", ...body }), { status, headers });
}

/** @param {Request} request */
function publicOrigin(request) {
  const fwdHost = request.headers.get("x-forwarded-host");
  const host = (fwdHost ? fwdHost.split(",")[0].trim() : "") || request.headers.get("host") || new URL(request.url).host;
  const fwdProto = request.headers.get("x-forwarded-proto");
  const proto = (fwdProto ? fwdProto.split(",")[0].trim() : "") || new URL(request.url).protocol.replace(":", "");
  return `${proto}://${host}`;
}

/** Same-origin browser request from the Midnight desk: Origin matches and the desk header is present. */
/** @param {Request} request */
function fromDesk(request) {
  const origin = request.headers.get("origin");
  if (!origin || request.headers.get(MIDNIGHT_HEADER) !== "1") return false;
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return false;
  try {
    return new URL(origin).host === new URL(publicOrigin(request)).host;
  } catch {
    return false;
  }
}

/** @param {Request} request */
function clientIp(request) {
  return request.headers.get("x-real-ip") || request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() || "unknown";
}

/** @param {Request} request @param {number} [max] @returns {Promise<{ error?: Response, body?: any }>} */
async function readBody(request, max = BODY_MAX) {
  const raw = await request.text();
  if (raw.length > max) return { error: json({ ok: false, detail: "Body is too large." }, 413) };
  try {
    const body = raw ? JSON.parse(raw) : {};
    return { body: body && typeof body === "object" ? body : {} };
  } catch {
    return { error: json({ ok: false, detail: "The request was not JSON." }, 400) };
  }
}

/** Refuse any body that names another chain or seat. */
/** @param {Record<string, unknown> | null | undefined} body */
function foreignSeat(body) {
  const chain = String(body?.chain ?? "").trim().toLowerCase();
  const seat = String(body?.seat ?? "").trim().toLowerCase();
  if (chain && chain !== "midnight") return `This is the Midnight desk. It does not write ${chain}.`;
  if (seat && seat !== "1" && seat !== "midnight" && seat !== "person 1") return `Seat ${seat} is not the Midnight seat.`;
  return "";
}

/** @param {MidnightDeps} deps */
function deskKeys(deps) {
  const seeds = midnightPqSeeds(deps.env ?? process.env);
  if (!seeds) return null;
  const tag = Buffer.from(seeds.mlDsa).toString("hex").slice(0, 16);
  if (!cachedKeys || cachedFor !== tag) {
    cachedKeys = midnightDeskKeys(seeds);
    cachedFor = tag;
  }
  return cachedKeys;
}

/** @param {MidnightDeps} deps */
async function sqlOf(deps) {
  if (!deps.sql) return null;
  return deps.sql();
}

/** POST /api/rail/midnight/session */
/** @param {Request} request @param {MidnightDeps} [deps] */
export async function handleMidnightSession(request, deps = {}) {
  if (request.method !== "POST") return json({ ok: false, detail: "Method not allowed." }, 405);
  if (!fromDesk(request)) return json({ ok: false, detail: "This request did not come from the Midnight desk on this site." }, 403);
  const read = await readBody(request);
  if (read.error) return read.error;
  const foreign = foreignSeat(read.body);
  if (foreign) return json({ ok: false, detail: foreign }, 403);
  const deskId = String(read.body.deskId || "").trim();
  if (!/^[A-Za-z0-9._~/:@-]{1,120}$/.test(deskId)) return json({ ok: false, detail: "Open a desk first. The session names one desk." }, 400);
  const env = deps.env ?? process.env;
  const key = midnightSessionKey(env);
  if (!key) return json({ ok: false, detail: "The Midnight desk key is not set on this deployment. No session was issued." }, 503);
  const now = deps.now ? deps.now() : Date.now();
  const issued = issueMidnightSession(key, deskId, now);
  const secure = publicOrigin(request).startsWith("https:") || midnightIsProduction(env);
  const cookie = midnightCookieHeader(issued.token, { secure, maxAge: Math.floor(MIDNIGHT_SESSION_MS / 1000) });
  return json({ ok: true, seat: "1", deskId, path: MIDNIGHT_COOKIE_PATH, detail: "A Midnight write session for this desk only. No other rail reads it." }, 200, [cookie]);
}

/** POST /api/rail/midnight */
/** @param {Request} request @param {MidnightDeps} [deps] */
export async function handleMidnightAnchor(request, deps = {}) {
  if (request.method !== "POST") return json({ ok: false, detail: "Method not allowed." }, 405);
  if (!fromDesk(request)) return json({ ok: false, detail: "This request did not come from the Midnight desk on this site." }, 403);
  const read = await readBody(request);
  if (read.error) return read.error;
  const body = read.body;
  const foreign = foreignSeat(body);
  if (foreign) return json({ ok: false, detail: foreign }, 403);
  if (body.op === "status") {
    const nonce = String(body.nonce || "");
    if (!/^[0-9a-f]{32}$/.test(nonce)) return json({ ok: false, detail: "Bad nonce. Nothing was sent." }, 400);
    let sql = null;
    try { sql = await sqlOf(deps); } catch { sql = null; }
    const prior = await readMidnightReceipt({ sql, nonce });
    if (prior?.tx) {
      return json({ ok: true, replay: true, statement: prior.statement, tx: prior.tx, url: prior.url, block: prior.block, address: prior.address, detail: "This request already has a receipt. Nothing new was sent." });
    }
    return json({ ok: false, detail: "No receipt is stored for this request. This check did not send a transaction." });
  }
  const normalized = normalizeSealFields(body.fields);
  if (!normalized.ok) return json({ ok: false, detail: normalized.detail }, normalized.status);
  const fields = normalized.fields;
  const statement = String(body.statement ?? "");
  if (!isStatementHex(statement)) return json({ ok: false, detail: "The statement must be exactly 32 bytes (64 lowercase hex). Nothing was sent." }, 400);
  const expected = midnightSealStatement(fields);
  if (statement !== expected) return json({ ok: false, statement: expected, detail: "The statement does not match these fields. Nothing was sent." }, 400);

  const env = deps.env ?? process.env;
  const keys = deskKeys({ ...deps, env });
  const live = body.confirm === MIDNIGHT_LIVE_CONFIRM && body.dryRun !== true;
  if (!keys) {
    return json({ ok: false, dryRun: !live, statement, detail: "The Midnight desk key is not set on this deployment. Nothing was signed or sent." }, 503);
  }
  const signed = signMidnightStatement(keys, statement);
  const payload = buildMidnightPayload(fields, statement, signed.pq);
  const checked = checkMidnightPayload(payload, statement);
  const verified = verifyMidnightStatement(keys, statement, signed.signatures, signed.pq);
  if (!checked.ok || !verified.ok) {
    return json({ ok: false, statement, detail: `The seal did not pass its own check (${checked.ok ? verified.detail : checked.detail}). Nothing was sent.` }, 500);
  }
  const base = { statement, payload, signatures: signed.signatures, keys: midnightPublicKeys(keys), kind: fields.kind, label: fields.label, nonce: fields.nonce };
  if (!live) {
    return json({ ok: true, dryRun: true, ...base, detail: `Dry run. The statement is signed with ML-DSA-87 and SLH-DSA-SHA2-256f. A live press deploys a Preview contract whose state is this ${payload.length}-byte JSON. Nothing was sent.` });
  }

  const now = deps.now ? deps.now() : Date.now();
  const session = openMidnightSession(midnightSessionKey(env), readCookieValue(request.headers.get("cookie") ?? "", MIDNIGHT_SESSION_COOKIE), now);
  if (!session) return json({ ok: false, dryRun: true, statement, detail: "Live Midnight writes need a Midnight desk session. Nothing was sent." }, 401);
  if (session.deskId !== fields.deskId) return json({ ok: false, dryRun: true, statement, detail: "This session belongs to another desk. Nothing was sent." }, 403);

  let sql = null;
  try { sql = await sqlOf(deps); } catch { return json({ ok: false, statement, detail: "The Midnight quota store did not answer. Nothing was sent." }, 503); }
  const nonce = await useMidnightNonce({ sql, nonce: fields.nonce, now });
  if (!nonce.ok) {
    if (nonce.replay) {
      const prior = await readMidnightReceipt({ sql, nonce: fields.nonce });
      if (prior?.tx) {
        return json({
          ok: true,
          replay: true,
          statement: prior.statement || statement,
          tx: prior.tx,
          url: prior.url,
          block: prior.block,
          address: prior.address,
          detail: "This request was already recorded. Nothing new was sent.",
        });
      }
      return json({ ok: false, unresolved: true, statement, detail: "This request was already started and has no receipt. Nothing new was sent." }, 409);
    }
    return json({ ok: false, statement, detail: nonce.detail }, 503);
  }
  const quota = await takeMidnightWrite({ sql, ip: clientIp(request), now });
  if (!quota.ok) return json({ ok: false, statement, detail: quota.detail }, 429);
  if (!deps.submit) return json({ ok: false, statement, detail: "No Midnight submitter on this deployment. Nothing was sent." }, 503);

  let moved;
  try {
    moved = await deps.submit(payload);
  } catch (error) {
    moved = { ok: false, detail: error instanceof Error ? error.message.slice(0, 220) : "Midnight did not accept the seal." };
  }
  if (moved.ok && moved.hash) {
    const url = `https://midnight-preview.subscan.io/extrinsic/0x${moved.hash}`;
    await rememberMidnightReceipt({ sql, nonce: fields.nonce, receipt: { tx: moved.hash, url, statement, block: moved.block, address: moved.address } });
    return json({ ok: true, ...base, tx: moved.hash, url, block: moved.block, address: moved.address, detail: `${moved.detail} Statement ${statement} is the contract state. The desk paid in test tokens. The file is not in this state. Not mainnet.` });
  }
  if (moved.pending) {
    await releaseMidnightNonce({ sql, nonce: fields.nonce });
    return json({ ok: false, notSubmitted: true, pending: true, statement, detail: `${moved.detail || "The desk has not submitted yet."} Nothing was submitted. Press again to continue the same desk. No other chain was called.` }, 503);
  }
  return json({ ok: false, ...base, pending: Boolean(moved.pending), detail: `${moved.detail || "Midnight did not accept the seal."} No other chain was called.` }, 502);
}

/** POST /api/rail/midnight/verify — verify under the desk keys only. */
/** @param {Request} request @param {MidnightDeps} [deps] */
export async function handleMidnightVerify(request, deps = {}) {
  if (request.method !== "POST") return json({ ok: false, detail: "Method not allowed." }, 405);
  const read = await readBody(request, VERIFY_BODY_MAX);
  if (read.error) return read.error;
  const keys = deskKeys({ ...deps, env: deps.env ?? process.env });
  if (!keys) return json({ ok: false, detail: "The Midnight desk key is not set on this deployment." }, 503);
  const statement = String(read.body.statement ?? "");
  let pq;
  if (read.body.payload != null) {
    const checked = checkMidnightPayload(String(read.body.payload), statement);
    if (!checked.ok) return json({ ok: false, detail: checked.detail }, 400);
    pq = checked.pq;
  }
  const result = verifyMidnightStatement(keys, statement, read.body.signatures, pq);
  return json({ ...result, keys: midnightPublicKeys(keys), ignored: read.body.publicKey || read.body.keys ? "Keys in the request were ignored." : undefined }, result.ok ? 200 : 400);
}

/** GET /api/rail/midnight — the pinned public keys. */
/** @param {Request} _request @param {MidnightDeps} [deps] */
export async function handleMidnightKeys(_request, deps = {}) {
  const keys = deskKeys({ ...deps, env: deps.env ?? process.env });
  if (!keys) return json({ ok: false, detail: "The Midnight desk key is not set on this deployment." }, 503);
  return json({ ok: true, keys: midnightPublicKeys(keys), detail: "Midnight desk keys. Same keys on every deploy while the desk seed is unchanged." });
}

/** Test hook. */
export function resetMidnightKeyCache() {
  cachedKeys = null;
  cachedFor = "";
}
