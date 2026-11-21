/**
 * HTTP handlers for the Starknet seat: /api/rail/starknet/session and /api/rail/starknet.
 * Starknet only. Any body naming another chain or seat is refused.
 */
import { COOKIE_PATH, ENV, LIVE_CONFIRM, SESSION_COOKIE, STARKNET_CHAIN, STARKNET_NETWORK, STARKNET_SEAT, RECORD_CONTRACT, RECORD_ENTRYPOINT, SN_SEPOLIA } from "./config.mjs";
import { bindingHash, cleanDeskId, cleanLabel, normalizeDigest, recordValues, wordHex } from "./statement.mjs";
import { PQ_ALGORITHM, keyFingerprint, verifyRecord } from "./pq.mjs";
import { codeAttemptAllowed, codeMatches, mintSession, noteCodeFailure, openSession, readCookieValue, sessionConfig, sessionCookie } from "./session.server.ts";
import { checkQuota, countWrite, quotaDurable } from "./quota.server.ts";
import { starknetSettings, writeStarknetRecord, type StarknetWrite } from "./anchor.server.ts";

type Env = Record<string, string | undefined>;

export type StarknetDeps = {
  env?: Env;
  now?: () => number;
  write?: (values: bigint[], env: Env) => Promise<StarknetWrite>;
};

function json(body: unknown, status = 200, cookies: string[] = []) {
  const headers = new Headers({ "content-type": "application/json", "cache-control": "no-store" });
  for (const cookie of cookies) headers.append("set-cookie", cookie);
  return new Response(JSON.stringify({ chain: STARKNET_CHAIN, ...(body as object) }), { status, headers });
}

function hostOf(request: Request) {
  const forwarded = request.headers.get("x-forwarded-host");
  return (forwarded ? forwarded.split(",")[0].trim() : "") || request.headers.get("host") || new URL(request.url).host;
}

function isHttps(request: Request) {
  const proto = request.headers.get("x-forwarded-proto");
  return ((proto ? proto.split(",")[0].trim() : "") || new URL(request.url).protocol.replace(":", "")) === "https";
}

/** CSRF check only. Authentication is the session cookie. */
function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  try {
    return new URL(origin).host === hostOf(request);
  } catch {
    return false;
  }
}

function clientIp(request: Request) {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "unknown";
}

/** Refuse a body that names any chain or seat other than Starknet / Person 2. */
export function otherChainNamed(body: Record<string, unknown>) {
  const chain = String(body.chain ?? "").trim().toLowerCase();
  const seat = String(body.seat ?? "").trim().toLowerCase();
  if (chain && chain !== STARKNET_CHAIN) return `This Starknet endpoint does not write ${chain}.`;
  if (seat && seat !== STARKNET_SEAT && seat !== STARKNET_CHAIN && seat !== "person 2") return `Seat ${seat} is not the Starknet seat.`;
  return "";
}

async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const body = await request.json();
    return body && typeof body === "object" ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export async function handleStarknetSession(request: Request, deps: StarknetDeps = {}) {
  const env = deps.env ?? process.env;
  const now = deps.now?.() ?? Date.now();
  const config = sessionConfig(env);
  if (request.method === "GET") {
    const session = openSession(readCookieValue(request.headers.get("cookie")), env, now);
    return json({
      ok: true,
      network: STARKNET_NETWORK,
      configured: config.secret && config.code,
      active: Boolean(session),
      fingerprint: session?.fp ?? "",
      deskId: session?.deskId ?? "",
      expiresAt: session ? new Date(session.exp).toISOString() : "",
      quotaDurable: quotaDurable(env),
    });
  }
  if (!sameOrigin(request)) return json({ ok: false, detail: "This request did not come from this site." }, 403);
  const body = await readJson(request);
  if (!body) return json({ ok: false, detail: "The request was not JSON." }, 400);
  const other = otherChainNamed(body);
  if (other) return json({ ok: false, detail: other }, 403);
  const secure = isHttps(request);
  if (body.op === "close") return json({ ok: true, active: false, detail: "The Starknet write session is closed in this browser." }, 200, [sessionCookie("", secure, 0)]);
  if (!config.secret || !config.code) {
    return json({ ok: false, detail: `Live Starknet writes are off: ${ENV.sessionSecret} and ${ENV.deskCode} must both be set on the server. Dry runs still work.` }, 503);
  }
  const ip = clientIp(request);
  if (!codeAttemptAllowed(ip, now)) return json({ ok: false, detail: "Too many wrong desk codes from this address. Wait 15 minutes." }, 429);
  if (!codeMatches(body.code, env)) {
    noteCodeFailure(ip, now);
    return json({ ok: false, detail: "That is not the Person 2 desk code. No session was opened." }, 401);
  }
  const fp = String(body.fingerprint ?? "").toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(fp)) return json({ ok: false, detail: "Send the sha256 fingerprint of this browser's ML-DSA-65 public key." }, 400);
  const minted = mintSession({ fp, deskId: cleanDeskId(body.deskId) }, env, now);
  return json({
    ok: true,
    active: true,
    fingerprint: fp,
    expiresAt: new Date(minted.session.exp).toISOString(),
    detail: "Person 2 write session open for this browser. It only signs Starknet Sepolia records made with this ML-DSA key.",
  }, 200, [sessionCookie(minted.value, secure)]);
}

export async function handleStarknetAnchor(request: Request, deps: StarknetDeps = {}) {
  const env = deps.env ?? process.env;
  const now = deps.now?.() ?? Date.now();
  if (!sameOrigin(request)) return json({ ok: false, detail: "This request did not come from this site." }, 403);
  const body = await readJson(request);
  if (!body) return json({ ok: false, detail: "The request was not JSON." }, 400);
  const other = otherChainNamed(body);
  if (other) return json({ ok: false, detail: other }, 403);

  const digest = normalizeDigest(body.digest);
  if (!digest) return json({ ok: false, detail: "The digest must be 32 or 48 bytes of hex." }, 400);
  const label = cleanLabel(body.label);
  const deskId = cleanDeskId(body.deskId);
  const publicKey = String(body.publicKey ?? "").toLowerCase();
  const signature = String(body.signature ?? "").toLowerCase();
  if (!verifyRecord(publicKey, signature, { digest, label, deskId })) {
    return json({ ok: false, verified: false, digest, detail: `${PQ_ALGORITHM} signature over this digest did not verify. Nothing was submitted.` }, 400);
  }
  const fingerprint = keyFingerprint(publicKey);
  const binding = bindingHash({ digest, publicKey, signature });
  const values = recordValues({ digest, binding });
  const record = {
    network: STARKNET_NETWORK,
    chainId: SN_SEPOLIA,
    contract: RECORD_CONTRACT,
    entrypoint: RECORD_ENTRYPOINT,
    event: "Approval(owner = desk, spender = desk, value)",
    values: values.map((value, index) => (index === values.length - 1 ? wordHex(value) : wordHex(value, digest.length === 96 && index === 1 ? 16 : 32))),
    tokensMoved: "0",
  };
  const pq = { algorithm: PQ_ALGORITHM, verified: true, publicKeyFingerprint: fingerprint, binding, signedInBrowser: true };
  const live = body.dryRun !== true && body.confirm === LIVE_CONFIRM;
  if (!live) {
    return json({ ok: true, dryRun: true, digest, label, deskId, pq, record, detail: "Dry run. The signature verified. Nothing was sent to Starknet." });
  }

  const session = openSession(readCookieValue(request.headers.get("cookie"), SESSION_COOKIE), env, now);
  if (!session) {
    return json({ ok: false, dryRun: true, digest, pq, detail: "Live Starknet writes need a Person 2 write session (desk code). Nothing was submitted." }, 401);
  }
  if (session.fp !== fingerprint) {
    return json({ ok: false, dryRun: true, digest, pq, detail: "This signature was made with a different ML-DSA key than the one this session was opened with. Nothing was submitted." }, 403);
  }
  const quota = await checkQuota(session.sid, env, now);
  if (!quota.ok) return json({ ok: false, digest, pq, quota, detail: quota.detail }, 429);

  const settings = starknetSettings(env);
  let written: StarknetWrite;
  try {
    written = await (deps.write ?? writeStarknetRecord)(values, env);
  } catch (error) {
    return json({ ok: false, digest, pq, record, capStrk: settings.capStrk, detail: error instanceof Error ? error.message.slice(0, 200) : "Starknet did not accept this. Nothing was counted." }, 502);
  }
  if (written.tx) await countWrite(session.sid, env, now);
  const after = written.tx ? await checkQuota(session.sid, env, now) : quota;
  return json({ ...written, dryRun: false, digest, label, deskId, pq, record, quota: after, cookiePath: COOKIE_PATH }, written.ok ? 200 : 502);
}
