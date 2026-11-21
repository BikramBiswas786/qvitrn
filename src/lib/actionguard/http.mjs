// @ts-nocheck
/**
 * HTTP surface for Action Guard repository mode.
 * Tokens stay in httpOnly cookies. Responses never include them.
 * Check runs are opt-in. Nothing here merges or deploys.
 */
import { createPrivateKey } from "node:crypto";
import { SignJWT } from "jose";
import { buildEvidence, checkRunPayload, evidenceDigestOf, githubCheckConclusion, patchDigestOf, staleReasons, stricterDecision } from "./live.mjs";
import { createGitHubProvider, safeName, safeRef } from "./github.mjs";
import { cookieHeader, cookieKeyMissingInProduction, newState, openPayload, readCookie, sealPayload, tokenStorageMode, verifyGithubSignature } from "./session.mjs";
import { deskIdForArchive, makeArchiveRecord } from "./archive.mjs";
import { asChain } from "./seats/ids.mjs";
import { appCookieName, handshakeDeskCookie, legacyAppCookieName, legacyTokenCookieName, tokenCookieName } from "./seats/cookies.mjs";
import { ACTION_GUARD_SCHEMA, LEGACY_ACTION_GUARD_SCHEMA, actionGuardTopicId } from "./seats/hedera/schema.mjs";
import { isTrustedTopicWriter, messagePayer } from "../qvitrn/topic-trust.mjs";
import { normalizeRepo } from "./lead.mjs";
import { analyze as runAnalysis, proofComment, stampSeals } from "./engines.mjs";
import { dealPq, signPq, verifyPq } from "./pq.mjs";

const APP_COOKIE = "ag_app";
const STATE_COOKIE = "ag_state";
const DESK_COOKIE = "ag_desk";
const COOKIE_PATH = "/api/action-guard";
const ACTION_GUARD_TOPIC_ID = actionGuardTopicId();
const seenDeliveries = new Set();
const anchorHits = new Map();

function json(body, status, cookies = []) {
  const headers = new Headers({
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  });
  for (const cookie of cookies) headers.append("set-cookie", cookie);
  return new Response(JSON.stringify(body), { status, headers });
}

function text(message, status, cookies = []) {
  const headers = new Headers({ "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" });
  for (const cookie of cookies) headers.append("set-cookie", cookie);
  return new Response(message, { status, headers });
}

function redirect(location, cookies) {
  const headers = new Headers({ location, "cache-control": "no-store" });
  for (const cookie of cookies) headers.append("set-cookie", cookie);
  return new Response(null, { status: 302, headers });
}

function publicOrigin(request) {
  const forwardedHost = request.headers.get("x-forwarded-host");
  const host = (forwardedHost ? forwardedHost.split(",")[0].trim() : "") || request.headers.get("host") || new URL(request.url).host;
  const forwardedProto = request.headers.get("x-forwarded-proto");
  const proto = (forwardedProto ? forwardedProto.split(",")[0].trim() : "") || new URL(request.url).protocol.replace(":", "");
  return `${proto}://${host}`;
}

function sameOrigin(request) {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  try {
    return new URL(origin).host === new URL(publicOrigin(request)).host;
  } catch {
    return false;
  }
}

function parseDeskCookie(value) {
  const raw = decodeURIComponent(value || "");
  if (!raw) return { chain: "", deskId: "" };
  if (raw.includes("|")) {
    const [chain, ...rest] = raw.split("|");
    return { chain: asChain(chain), deskId: normalizeRepo(rest.join("|")) };
  }
  return { chain: "", deskId: normalizeRepo(raw) };
}

function sessionOf(request, deskId = "", seat = "") {
  const chain = asChain(seat) || asChain("hedera");
  const names = [tokenCookieName(chain, deskId)].filter(Boolean);
  if (chain === "hedera") names.push(legacyTokenCookieName(deskId));
  for (const name of names) {
    const payload = openPayload(readCookie(request.headers.get("cookie") ?? "", name));
    if (!payload?.token || !payload.exp || payload.exp <= Date.now()) continue;
    if (deskId && payload.deskId && payload.deskId !== deskId) continue;
    if (payload.chain && asChain(payload.chain) !== chain) continue;
    return { ...payload, chain };
  }
  return null;
}

/** @param {string | number} appId @param {string} pem */
export async function appJwt(appId, pem) {
  const key = createPrivateKey(pem);
  return await new SignJWT({})
    .setProtectedHeader({ alg: "RS256" })
    .setIssuer(String(appId))
    .setIssuedAt(Math.floor(Date.now() / 1000) - 60)
    .setExpirationTime("9m")
    .sign(key);
}

function manifestFor(origin, state) {
  const suffix = state.slice(0, 4);
  return {
    name: `QV Action Guard ${suffix}`,
    url: origin,
    redirect_url: `${origin}/api/action-guard`,
    callback_urls: [`${origin}/api/action-guard`],
    setup_url: `${origin}/api/action-guard`,
    public: false,
    default_permissions: {
      metadata: "read",
      contents: "read",
      pull_requests: "write",
      checks: "write",
    },
    default_events: [],
    request_oauth_on_install: false,
    hook_attributes: { url: `${origin}/api/action-guard`, active: false },
  };
}

async function githubFetch(url, options) {
  return fetch(url, options);
}

/**
 * The Hedera seat's writer, injected only by the Person 3 route /api/action-guard/hedera after it has
 * checked a Hedera session. Without it, this module never writes the Hedera topic: the seat is decided
 * on the server, not by the request body.
 * @typedef {{
 *   account: string,
 *   authorize: () => Promise<{ ok: true } | { ok: false, status: number, detail: string }>,
 *   writeTopic: (note: Record<string, unknown>) => Promise<{ sequence: string, tx: string }>,
 * }} HederaDeskWriter
 */

/**
 * @param {Request} request
 * @param {{ fetch?: typeof fetch, hedera?: HederaDeskWriter }} [deps]
 */
export async function handleActionGuard(request, deps = {}) {
  const fetchImpl = deps.fetch ?? githubFetch;
  const url = new URL(request.url);
  if (request.method === "GET") return handleGet(request, url, fetchImpl);
  if (request.method !== "POST") return json({ ok: false, detail: "Method not allowed." }, 405);
  const raw = await request.text();
  if (raw.length > 1_000_000) return json({ ok: false, detail: "Body is too large." }, 413);
  if (request.headers.get("x-github-event")) return handleWebhook(request, raw);
  if (!sameOrigin(request)) return json({ ok: false, detail: "This request did not come from this site." }, 403);
  /** @type {any} */
  let body;
  try {
    body = raw ? JSON.parse(raw) : {};
  } catch {
    return json({ ok: false, detail: "JSON body required." }, 400);
  }
  try {
    return await handleOp(request, body, fetchImpl, deps.hedera ?? null);
  } catch (error) {
    const status = Number(error?.status) || 400;
    const detail = error instanceof Error ? error.message : "Request refused.";
    return json({ ok: false, detail }, status >= 400 && status < 600 ? status : 400);
  }
}

async function handleWebhook(request, raw) {
  const secret = process.env.ACTION_GUARD_WEBHOOK_SECRET;
  if (!secret) return json({ ok: false, detail: "ACTION_GUARD_WEBHOOK_SECRET is not set. Webhook refused." }, 401);
  const signature = request.headers.get("x-hub-signature-256");
  if (!verifyGithubSignature(secret, raw, signature)) return json({ ok: false, detail: "Webhook signature refused." }, 401);
  const delivery = request.headers.get("x-github-delivery") ?? "";
  if (!/^[0-9a-f-]{16,80}$/i.test(delivery) || seenDeliveries.has(delivery)) {
    return json({ ok: false, detail: "Webhook delivery was replayed or malformed." }, 401);
  }
  seenDeliveries.add(delivery);
  if (seenDeliveries.size > 500) seenDeliveries.clear();
  return json({
    ok: true,
    evaluated: false,
    detail:
      "Webhook signature checked. This deployment does not store installation tokens, so it did not re-evaluate. Run the evaluation again. A new head makes the old result stale.",
  }, 202);
}

/** @param {Request} request @param {URL} url @param {typeof fetch} fetchImpl */
async function handleGet(request, url, fetchImpl) {
  const secure = publicOrigin(request).startsWith("https:");
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state") ?? "";
  const expected = readCookie(request.headers.get("cookie") ?? "", STATE_COOKIE);
  const installation = url.searchParams.get("installation_id");
  if (code) {
    if (!expected || state !== expected) return text("GitHub returned a state this browser did not start. Connect again.", 400);
    const exchanged = await fetchImpl(`https://api.github.com/app-manifests/${encodeURIComponent(code)}/conversions`, {
      method: "POST",
      headers: { accept: "application/vnd.github+json", "user-agent": "qvitrn-action-guard" },
    });
    const app = await exchanged.json().catch(() => null);
    if (!exchanged.ok || !app?.pem || !app?.id || !app?.slug) {
      return text("GitHub did not finish creating the app. No repository was read.", exchanged.status || 400);
    }
    const sealed = sealPayload({ id: app.id, slug: app.slug, pem: app.pem });
    const cookie = cookieHeader(APP_COOKIE, sealed, { maxAge: 15 * 60, path: COOKIE_PATH, secure });
    return redirect(`https://github.com/apps/${encodeURIComponent(app.slug)}/installations/new?state=${encodeURIComponent(state)}`, [cookie]);
  }
  if (installation) {
    if (!expected || state !== expected) return text("Installation state did not match this browser. Connect again.", 400);
    const app = openPayload(readCookie(request.headers.get("cookie") ?? "", APP_COOKIE));
    if (!app?.pem || !app?.id) return text("The app key for this connection is missing or expired. Connect again.", 400);
    const jwt = await appJwt(app.id, app.pem);
    const minted = await fetchImpl(`https://api.github.com/app/installations/${encodeURIComponent(installation)}/access_tokens`, {
      method: "POST",
      headers: {
        accept: "application/vnd.github+json",
        authorization: `Bearer ${jwt}`,
        "user-agent": "qvitrn-action-guard",
      },
    });
    const tokenBody = await minted.json().catch(() => null);
    if (!minted.ok || !tokenBody?.token) return text("GitHub did not issue an installation token. No repository was read.", minted.status || 400);
    const info = await fetchImpl(`https://api.github.com/app/installations/${encodeURIComponent(installation)}`, {
      headers: { accept: "application/vnd.github+json", authorization: `Bearer ${jwt}`, "user-agent": "qvitrn-action-guard" },
    });
    const installationBody = await info.json().catch(() => ({}));
    const exp = Date.parse(tokenBody.expires_at ?? "") || Date.now() + 50 * 60 * 1000;
    const boundInfo = parseDeskCookie(readCookie(request.headers.get("cookie") ?? "", DESK_COOKIE) || "");
    const bound = boundInfo.deskId;
    const chain = boundInfo.chain || "hedera";
    if (!bound) return text("Connect GitHub from the open repository desk. This install was not bound to one repository.", 400);
    const login = installationBody.account?.login ?? "";
    const sealed = sealPayload({
      token: tokenBody.token,
      exp,
      login,
      installationId: Number(installation),
      deskId: bound,
      chain,
    });
    const appRecord = sealPayload({
      id: app.id,
      slug: app.slug,
      pem: app.pem,
      installationId: Number(installation),
      login,
      deskId: bound,
      chain,
    });
    const maxAge = Math.max(60, Math.floor((exp - Date.now()) / 1000) - 60);
    const cookies = [
      cookieHeader(tokenCookieName(chain, bound), sealed, { maxAge, path: COOKIE_PATH, secure }),
      cookieHeader(appCookieName(chain, bound), appRecord, { maxAge: 30 * 24 * 60 * 60, path: COOKIE_PATH, secure }),
      cookieHeader(APP_COOKIE, "", { maxAge: 0, path: COOKIE_PATH, secure }),
      cookieHeader(DESK_COOKIE, "", { maxAge: 0, path: COOKIE_PATH, secure }),
      cookieHeader(handshakeDeskCookie(chain), "", { maxAge: 0, path: COOKIE_PATH, secure }),
    ];
    return redirect(`/action-guard/desk/${chain}?connected=1`, cookies);
  }
  return text("Action Guard repository API. Connect from the Action Guard page.", 200);
}

function askedDesk(body) {
  return normalizeRepo(body?.deskId || "");
}

function askedSeat(body) {
  return asChain(body?.seat || body?.chain || "");
}

function sessionMatches(session, body) {
  const asked = askedDesk(body);
  return Boolean(session && asked && session.deskId === asked);
}

/**
 * The installation token lasts about an hour. The app key for this desk lasts 30 days.
 * A refresh mints a new token without asking the person to disconnect.
 * @param {Request} request @param {string} asked @param {typeof fetch} fetchImpl
 */
async function ensureSession(request, asked, fetchImpl, seat) {
  const chain = asChain(seat) || asChain("hedera");
  const current = sessionOf(request, asked, chain);
  if (current) return { session: current, cookies: [] };
  if (!asked) return { session: null, cookies: [] };
  const names = [appCookieName(chain, asked)];
  if (chain === "hedera") names.push(legacyAppCookieName(asked));
  let saved = null;
  for (const name of names) {
    const opened = openPayload(readCookie(request.headers.get("cookie") ?? "", name));
    if (opened?.pem && opened?.id && opened?.installationId && opened.deskId === asked) {
      saved = opened;
      break;
    }
  }
  if (!saved) return { session: null, cookies: [] };
  const secure = publicOrigin(request).startsWith("https:");
  try {
    const jwt = await appJwt(saved.id, saved.pem);
    const minted = await fetchImpl(`https://api.github.com/app/installations/${encodeURIComponent(saved.installationId)}/access_tokens`, {
      method: "POST",
      headers: {
        accept: "application/vnd.github+json",
        authorization: `Bearer ${jwt}`,
        "user-agent": "qvitrn-action-guard",
      },
    });
    const tokenBody = await minted.json().catch(() => null);
    if (!minted.ok || !tokenBody?.token) return { session: null, cookies: [] };
    const exp = Date.parse(tokenBody.expires_at ?? "") || Date.now() + 50 * 60 * 1000;
    const session = {
      token: tokenBody.token,
      exp,
      login: saved.login ?? "",
      installationId: Number(saved.installationId),
      deskId: asked,
      chain,
    };
    const maxAge = Math.max(60, Math.floor((exp - Date.now()) / 1000) - 30);
    return {
      session,
      cookies: [cookieHeader(tokenCookieName(chain, asked), sealPayload(session), { maxAge, path: COOKIE_PATH, secure })],
    };
  } catch {
    return { session: null, cookies: [] };
  }
}

/**
 * Refuse a Hedera topic write unless the Person 3 route injected the Hedera seat writer.
 * @param {HederaDeskWriter | null} hedera
 * @returns {HederaDeskWriter}
 */
function requireHederaSeat(hedera) {
  if (!hedera || typeof hedera.writeTopic !== "function" || typeof hedera.authorize !== "function") {
    throw Object.assign(new Error("Hedera topic writes go only through the Person 3 desk route (/api/action-guard/hedera) with a Hedera session. Nothing was written."), { status: 403 });
  }
  return hedera;
}

/** @param {HederaDeskWriter} hedera */
async function authorizeHederaWrite(hedera) {
  const allowed = await hedera.authorize();
  if (!allowed.ok) throw Object.assign(new Error(allowed.detail), { status: allowed.status });
}

/** @param {Request} request @param {any} body @param {typeof fetch} fetchImpl @param {HederaDeskWriter | null} hedera */
async function handleOp(request, body, fetchImpl, hedera) {
  const secure = publicOrigin(request).startsWith("https:");
  const origin = publicOrigin(request);
  if (body.op === "status") {
    const asked = askedDesk(body);
    const held = await ensureSession(request, asked, fetchImpl, askedSeat(body));
    const mine = Boolean(held.session);
    return json({
      ok: true,
      connected: mine,
      provider: mine ? "github" : "none",
      account: mine ? held.session.login ?? "" : "",
      deskId: mine ? held.session.deskId : "",
      tokenStorage: tokenStorageMode(),
      encryptedCookie: tokenStorageMode() === "aes-256-gcm",
      permissions: ["metadata:read", "contents:read", "pull_requests:write", "checks:write"],
      secrets: "not requested",
      externalWrites: "check-or-review-only",
      automaticMerge: false,
      automaticDeployment: false,
      persists: mine ? "until this desk disconnects, or for 30 days" : "not connected",
      detail: mine
        ? "GitHub stays on this desk until you press Disconnect. A new installation token is minted from this desk's app key when the hour-long token expires. Another desk cannot read it."
        : "No repository is connected on this desk.",
    }, 200, held.cookies);
  }
  if (body.op === "connect-start") {
    if (cookieKeyMissingInProduction()) {
      return json({ ok: false, detail: "ACTION_GUARD_COOKIE_KEY is not set. This production deployment will not store a GitHub cookie in the clear." }, 503);
    }
    const chain = askedSeat(body);
    if (!chain) return json({ ok: false, detail: "Connect GitHub from one seat. Pick Person 1, Person 2, or Person 3 first." }, 400);
    const state = newState();
    const cookies = [cookieHeader(STATE_COOKIE, state, { maxAge: 15 * 60, path: COOKIE_PATH, secure })];
    if (body.deskId != null && String(body.deskId) !== "") {
      const deskId = normalizeRepo(body.deskId);
      if (!deskId) return json({ ok: false, detail: "The desk must be a repository, written as owner/name." }, 400);
      cookies.push(cookieHeader(DESK_COOKIE, encodeURIComponent(`${chain}|${deskId}`), { maxAge: 15 * 60, path: COOKIE_PATH, secure }));
      cookies.push(cookieHeader(handshakeDeskCookie(chain), encodeURIComponent(deskId), { maxAge: 15 * 60, path: COOKIE_PATH, secure }));
    }
    return json({
      ok: true,
      action: `https://github.com/settings/apps/new?state=${encodeURIComponent(state)}`,
      manifest: manifestFor(origin, state),
      permissions: [
        "Contents: read (including workflow files)",
        "Pull requests: write — a comment or a review is posted only when you press that button",
        "Checks: write — only when you publish a result",
        "Metadata: read",
        "Secrets: none",
        "Administration: none",
        "Deployments: none",
        "Merge: not requested",
      ],
    }, 200, cookies);
  }
  if (body.op === "disconnect") {
    const asked = askedDesk(body);
    const chain = askedSeat(body) || "hedera";
    const session = sessionOf(request, asked, chain);
    if (session && asked && session.deskId !== asked) {
      return json({ ok: false, detail: "Nothing was disconnected on this desk." }, 403);
    }
    const desk = asked || session?.deskId || "";
    const cookies = [
      cookieHeader(tokenCookieName(chain, desk), "", { maxAge: 0, path: COOKIE_PATH, secure }),
      cookieHeader(appCookieName(chain, desk), "", { maxAge: 0, path: COOKIE_PATH, secure }),
      cookieHeader(APP_COOKIE, "", { maxAge: 0, path: COOKIE_PATH, secure }),
      cookieHeader(STATE_COOKIE, "", { maxAge: 0, path: COOKIE_PATH, secure }),
      cookieHeader(DESK_COOKIE, "", { maxAge: 0, path: COOKIE_PATH, secure }),
      cookieHeader(handshakeDeskCookie(chain), "", { maxAge: 0, path: COOKIE_PATH, secure }),
    ];
    return json({ ok: true, connected: false, detail: "Disconnected on this desk only. Another desk is unchanged. GitHub may still list the app until you delete it." }, 200, cookies);
  }
  if (body.op === "evaluate-public") return json({ ok: true, evidence: await evaluatePublic(body, fetchImpl) });
  if (body.op === "public-refs") return json({ ok: true, ...(await publicRefs(body, fetchImpl)) });
  if (body.op === "analyze") return analyzeDesk(request, body, fetchImpl);
  if (body.op === "post-comment") return postDeskComment(request, body, fetchImpl);
  if (body.op === "verify-report") return json({ ok: verifyPq(body.proof, body.message), detail: verifyPq(body.proof, body.message) ? "Category-5 pair verifies over this bundle." : "Category-5 pair refused." });
  if (body.op === "anchor-public") return json({ ok: true, ...(await anchorPublic(request, body, fetchImpl, hedera)) });
  if (body.op === "archive-public") return json({ ok: true, ...(await listPublicArchive(body, fetchImpl)) });
  if (body.op === "approve-report") return approveReport(request, body, fetchImpl, hedera);
  if (body.op === "anchor-evidence") requireHederaSeat(hedera);
  const asked = askedDesk(body);
  const held = await ensureSession(request, asked, fetchImpl, askedSeat(body));
  if (!held.session || (asked && held.session.deskId !== asked)) {
    return json({ ok: false, connected: false, account: "", detail: "Connect GitHub on this repository desk first. No token was sent from the page." }, 401, held.cookies);
  }
  const session = held.session;
  const provider = createGitHubProvider(session.token, fetchImpl);
  if (body.op === "repos") return json({ ok: true, account: session.login, repositories: await provider.listRepositories() }, 200, held.cookies);
  if (body.op === "branches") return json({ ok: true, branches: await provider.getBranches(body.owner, body.repo) }, 200, held.cookies);
  if (body.op === "pulls") return json({ ok: true, pulls: await provider.getPullRequests(body.owner, body.repo) }, 200, held.cookies);
  if (body.op === "evaluate") return json({ ok: true, evidence: await evaluateConnected(provider, body) }, 200, held.cookies);
  if (body.op === "publish-check") return json({ ok: true, ...(await publish(provider, body)) }, 200, held.cookies);
  if (body.op === "anchor-evidence") return json({ ok: true, ...(await anchorEvidence(provider, body, session, requireHederaSeat(hedera))) }, 200, held.cookies);
  if (body.op === "archive") return json({ ok: true, ...(await listAccountArchive(session, body, fetchImpl)) }, 200, held.cookies);
  return json({ ok: false, detail: "Unknown operation." }, 400, held.cookies);
}

function privateRepo(error) {
  if (error?.status !== 404) return null;
  return Object.assign(new Error("This repository is private or does not exist. Connect GitHub on this desk."), { status: 404 });
}

function readOf(kind, body, base, head, files, commits, baseSha, headSha) {
  const short = (sha) => String(sha || "").slice(0, 12);
  const pull = body.pullNumber ? Number(body.pullNumber) : null;
  const askedHead = String(body.head || "").trim();
  const askedBase = String(body.base || "").trim();
  const collapsed = kind !== "history" && kind !== "commit" && (!askedHead || askedHead === (askedBase || base));
  let note = "";
  if (kind === "history") {
    note = `Old commits: ${commits.length} commit message${commits.length === 1 ? "" : "s"} ending at ${short(headSha) || "unknown"}. The file diff, when GitHub returned one, is the span from the oldest of those commits to the newest. This is not a pull request.`;
  } else if (kind === "commit") {
    note = `One commit ${short(headSha)} against parent ${short(baseSha)}. ${files.length} file${files.length === 1 ? "" : "s"}. Not a pull request and not the last 20 commits.`;
  } else if (kind === "merge") {
    note = collapsed
      ? `No separate head. Analyze merge read the latest commit on ${base} (${short(headSha)}), not a merge of two branches. Pick a head that is not the base.`
      : `Merge candidate ${base}@${short(baseSha)}..${head}@${short(headSha)}, ${files.length} files. This does not merge.`;
  } else {
    note = pull
      ? `Pull request #${pull}: ${base}@${short(baseSha)}..${head}@${short(headSha)}, ${files.length} files.`
      : collapsed
        ? `No pull request and no separate head. This read is the latest commit on ${base} (${short(headSha)}), not an open pull request.`
        : `Branch diff ${base}@${short(baseSha)}..${head}@${short(headSha)}, ${files.length} files. No pull request number was selected, so this is the compare, not a GitHub pull-request review.`;
  }
  return {
    kind,
    fileCount: files.length,
    commitCount: commits.length,
    baseSha,
    headSha,
    pullNumber: Number.isInteger(pull) ? pull : null,
    collapsed,
    subjects: commits.slice(0, 20).map((commit) => ({
      sha: short(commit.sha),
      message: String(commit.message || "").slice(0, 120),
    })),
    note,
  };
}

async function branchOrDefault(provider, owner, repo, asked, fallback) {
  const name = asked || fallback;
  try {
    const commit = await provider.getCommit(owner, repo, name);
    if (commit?.sha) return name;
  } catch (error) {
    if (error?.status !== 404 && error?.status !== 422) throw error;
    if (name === fallback) throw error;
  }
  const commit = await provider.getCommit(owner, repo, fallback);
  if (!commit?.sha) throw Object.assign(new Error(`No commit found on ${fallback}.`), { status: 422 });
  return fallback;
}

async function evaluatePublic(body, fetchImpl) {
  const owner = safeName(body.owner, "Owner");
  const repo = safeName(body.repo, "Repository");
  const provider = createGitHubProvider(null, fetchImpl);
  let meta;
  try {
    meta = await provider.getRepository(owner, repo);
  } catch (error) {
    const refused = privateRepo(error);
    if (refused) throw refused;
    throw error;
  }
  if (meta.private) {
    throw Object.assign(new Error("This repository is private. Connect GitHub. It was not read."), { status: 404 });
  }
  let base = body.base ? safeRef(String(body.base)) : "";
  base = await branchOrDefault(provider, owner, repo, base, meta.defaultBranch || "main");
  let head = body.head ? safeRef(String(body.head)) : "";
  if (!head || head === base) {
    const commit = await provider.getCommit(owner, repo, head || base);
    if (!commit.parentSha) throw Object.assign(new Error("That commit has no parent, so there is no diff to read."), { status: 422 });
    base = commit.parentSha;
    head = commit.sha;
  }
  return finishEvidence(provider, { ...body, owner, repo, base, head, visibility: "public", providerName: "public-github" });
}

async function publicRefs(body, fetchImpl) {
  const owner = safeName(body.owner, "Owner");
  const repo = safeName(body.repo, "Repository");
  const provider = createGitHubProvider(null, fetchImpl);
  let meta;
  try {
    meta = await provider.getRepository(owner, repo);
  } catch (error) {
    const refused = privateRepo(error);
    if (refused) throw refused;
    throw error;
  }
  if (meta.private) throw Object.assign(new Error("This repository is private. Connect GitHub on this desk."), { status: 404 });
  const branches = await provider.getBranches(owner, repo);
  return { defaultBranch: meta.defaultBranch, branches };
}

async function analyzeDesk(request, body, fetchImpl) {
  const asked = askedDesk(body);
  const held = await ensureSession(request, asked, fetchImpl, askedSeat(body));
  const owner = safeName(body.owner, "Owner");
  const repo = safeName(body.repo, "Repository");
  const provider = held.session
    ? createGitHubProvider(held.session.token, fetchImpl)
    : createGitHubProvider(null, fetchImpl);
  let meta;
  try {
    meta = await provider.getRepository(owner, repo);
  } catch (error) {
    const refused = privateRepo(error);
    if (refused) throw refused;
    throw error;
  }
  if (!held.session && meta.private) {
    throw Object.assign(new Error("This repository is private. Connect GitHub on this desk."), { status: 404 });
  }
  const kind = body.kind === "commit" || body.kind === "history" || body.kind === "merge" ? body.kind : "pr";
  const fallback = meta.defaultBranch || "main";
  const base = await branchOrDefault(provider, owner, repo, body.base ? safeRef(String(body.base)) : "", fallback);
  let head = body.head ? safeRef(String(body.head)) : "";
  if (head) {
    try {
      const named = await provider.getCommit(owner, repo, head);
      if (!named?.sha) head = "";
    } catch (error) {
      if (error?.status !== 404 && error?.status !== 422) throw error;
      throw Object.assign(new Error(`No commit found for ${head}. Leave Head empty to read the latest commit on ${base}.`), { status: 422 });
    }
  }
  if (!head) head = base;
  let files = [];
  let commits = [];
  let baseSha = "";
  let headSha = "";
  if (kind === "history") {
    commits = await provider.getCommits(owner, repo, head, 20);
    headSha = commits[0]?.sha || "";
    baseSha = commits.at(-1)?.sha || "";
    if (baseSha && headSha && baseSha !== headSha) {
      try {
        const compared = await provider.getCompare(owner, repo, baseSha, headSha);
        files = compared.files;
        const paths = files.map((file) => file.path);
        if (commits[0]) commits[0] = { ...commits[0], paths };
      } catch {
        files = [];
      }
    }
  } else {
    const compared = head === base
      ? await (async () => {
          const commit = await provider.getCommit(owner, repo, base);
          if (!commit.parentSha) throw Object.assign(new Error("That commit has no parent."), { status: 422 });
          return provider.getCompare(owner, repo, commit.parentSha, commit.sha);
        })()
      : await provider.getCompare(owner, repo, base, head);
    files = compared.files;
    baseSha = compared.baseCommitSha;
    headSha = compared.headCommitSha;
    commits = compared.commits || [];
    const paths = files.map((file) => file.path);
    if (kind === "commit") {
      const commit = await provider.getCommit(owner, repo, headSha);
      commits = [{
        sha: headSha,
        message: commit.message || commits.at(-1)?.message || "",
        author: commit.author || commits.at(-1)?.author || "",
        parents: [baseSha],
        paths,
      }];
    } else if (commits.length) {
      const last = commits.length - 1;
      commits[last] = { ...commits[last], paths: commits[last].paths?.length ? commits[last].paths : paths };
    } else {
      commits = [{ sha: headSha, message: "", author: "", parents: [baseSha], paths }];
    }
  }
  const input = {
    owner, repo, base, head, baseSha, headSha,
    pullNumber: body.pullNumber ? Number(body.pullNumber) : null,
    intent: typeof body.intent === "string" ? body.intent.slice(0, 240) : "",
    files, commits,
  };
  const result = stampSeals(runAnalysis(body.model || "all", input), false);
  const keys = dealPq();
  const proof = signPq(keys, result.bundleDigest);
  const verified = verifyPq(proof, result.bundleDigest);
  stampSeals(result, verified);
  const report = {
    ok: true,
    kind,
    read: readOf(kind, body, base, head, files, commits, baseSha, headSha),
    repository: `${owner}/${repo}`,
    baseSha,
    headSha,
    ...result,
    signature: {
      type: proof.type,
      message: proof.message,
      mlDsa87: { algorithm: proof.mlDsa87.algorithm, publicKey: proof.mlDsa87.publicKey, value: proof.mlDsa87.value, status: verified ? "verified" : "refused" },
      slhDsa: { algorithm: proof.slhDsa.algorithm, publicKey: proof.slhDsa.publicKey, value: proof.slhDsa.value, status: verified ? "verified" : "refused" },
      verified,
      note: "One process. The signing keys were made for this response and are not kept. Source text is not in the signed message.",
    },
  };
  report.comment = proofComment(report);
  return json(report, 200, held.cookies);
}

/** One step after analysis. Private and public repositories use the same post. Nothing is merged. */
async function postDeskComment(request, body, fetchImpl) {
  const asked = askedDesk(body);
  const held = await ensureSession(request, asked, fetchImpl, askedSeat(body));
  if (!held.session) {
    throw Object.assign(new Error("Connect GitHub on this desk. A public repository and a private repository use the same comment. Nothing was posted."), { status: 401 });
  }
  const response = await analyzeDesk(request, body, fetchImpl);
  const report = await response.json();
  if (!report.ok) return json(report, response.status, held.cookies);
  if (!report.headSha) throw Object.assign(new Error("That read has no commit to comment on. Nothing was posted."), { status: 422 });
  const [owner, repo] = String(report.repository || "").split("/");
  const provider = createGitHubProvider(held.session.token, fetchImpl);
  const decision = report.consensus?.decision || "PROPOSED";
  const pull = Number(body.pullNumber);
  const comment = proofComment(report, body.sealJson, body.tx);
  const posted = Number.isInteger(pull) && pull > 0
    ? await provider.createReview(owner, repo, pull, { commit_id: report.headSha, event: "COMMENT", body: comment })
    : await provider.createCheckRun(owner, repo, {
        name: "Q-VITRN Action Guard",
        head_sha: report.headSha,
        status: "completed",
        conclusion: githubCheckConclusion(decision),
        output: { title: `Comment — ${decision}`, summary: comment },
      });
  const where = Number.isInteger(pull) && pull > 0 ? "pull-request" : "commit";
  return json({
    ok: true,
    where,
    url: posted.url,
    id: posted.id,
    comment,
    bundleDigest: report.bundleDigest,
    decision,
    detail: where === "pull-request"
      ? "Posted the proof as a pull request comment. A private repository and a public repository use this same step. Nothing was merged."
      : "Posted the proof as a check on the commit. A private repository and a public repository use this same step. Nothing was merged.",
  }, 200, held.cookies);
}

async function evaluateConnected(provider, body) {
  const owner = safeName(body.owner, "Owner");
  const repo = safeName(body.repo, "Repository");
  const meta = await provider.getRepository(owner, repo);
  return finishEvidence(provider, { ...body, owner, repo, visibility: meta.visibility, providerName: "github" });
}

async function finishEvidence(provider, body) {
  const compared = await provider.getCompare(body.owner, body.repo, body.base, body.head);
  const evidence = buildEvidence({
    provider: body.providerName,
    owner: body.owner,
    repository: body.repo,
    visibility: body.visibility,
    pullRequestNumber: body.pullNumber == null || body.pullNumber === "" ? null : Number(body.pullNumber),
    baseRef: String(body.base),
    headRef: String(body.head),
    baseCommitSha: compared.baseCommitSha,
    headCommitSha: compared.headCommitSha,
    files: compared.files,
  });
  const previous = body.previous;
  const prior = previous && typeof previous === "object" ? staleReasons(previous, evidence) : [];
  return prior.length ? { ...evidence, previous: { decision: "STALE", reasonCodes: prior, patchDigest: previous.patchDigest, headCommitSha: previous.headCommitSha } } : evidence;
}

async function publish(provider, body) {
  const owner = safeName(body.owner, "Owner");
  const repo = safeName(body.repo, "Repository");
  const meta = await provider.getRepository(owner, repo);
  const base = body.base ? safeRef(String(body.base)) : meta.defaultBranch || "main";
  const head = body.head ? safeRef(String(body.head)) : "";
  if (!head) throw Object.assign(new Error("Pick a head before publishing a check."), { status: 400 });
  const compared = await provider.getCompare(owner, repo, base, head);
  const evidence = buildEvidence({
    provider: "github",
    owner,
    repository: repo,
    visibility: meta.visibility,
    pullRequestNumber: body.pullNumber == null || body.pullNumber === "" ? null : Number(body.pullNumber),
    baseRef: String(base),
    headRef: String(head),
    baseCommitSha: compared.baseCommitSha,
    headCommitSha: compared.headCommitSha,
    files: compared.files,
  });
  if (evidence.decision === "MOCK_STAGED") throw new Error("Refusing to publish a mock state.");
  const guard = stampSeals(runAnalysis("all", {
    owner,
    repo,
    base,
    head,
    baseSha: compared.baseCommitSha,
    headSha: compared.headCommitSha,
    pullNumber: evidence.pullRequestNumber,
    intent: typeof body.intent === "string" ? body.intent.slice(0, 240) : "",
    files: compared.files,
    commits: compared.commits || [],
  }), null);
  const shown = stricterDecision(evidence.decision, guard.consensus?.decision || "PROPOSED");
  const blocked = shown === "DENIED" || shown === "HELD" || shown === "FAILED";
  const payload = checkRunPayload({
    ...evidence,
    decision: shown,
    explanation: [
      evidence.explanation,
      guard.consensus?.draft?.paragraph || guard.consensus?.note || "",
      `Bundle ${guard.bundleDigest}. The same compare produces this digest again.`,
      "GitHub stops the merge only if this repository requires the check Q-VITRN Action Guard, or requires approving reviews. This app cannot turn that requirement on.",
    ].filter(Boolean).join(" "),
  });
  payload.conclusion = githubCheckConclusion(shown);
  if (shown === "DENIED") payload.output.title = "DENIED — gate refuses this change";
  else if (shown === "HELD") payload.output.title = "HELD — gate refuses this merge";
  else if (shown === "FAILED") payload.output.title = "FAILED — this compare could not be read";
  else payload.output.title = "PROPOSED — no high or critical finding in this diff";
  const check = await provider.createCheckRun(owner, repo, payload);
  let review = null;
  let reviewDetail = "";
  if (blocked && evidence.pullRequestNumber) {
    try {
      review = await provider.createReview(owner, repo, evidence.pullRequestNumber, {
        commit_id: evidence.headCommitSha,
        event: "REQUEST_CHANGES",
        body: [
          "Q-VITRN Action Guard",
          `Decision: ${shown}`,
          `Bundle: ${guard.bundleDigest}`,
          guard.consensus?.draft?.paragraph || "",
          "This review does not merge. GitHub blocks the merge only if this repository requires this check or approving reviews.",
        ].filter(Boolean).join("\n"),
      });
      reviewDetail = `GitHub review ${review.id} requested changes.`;
    } catch (error) {
      reviewDetail = `Check published. Pull-request review was not posted: ${error instanceof Error ? error.message : "refused"}.`;
    }
  }
  return {
    evidence: {
      ...evidence,
      decision: shown,
      externalWrites: "check-run",
      postcondition: { type: "github-check-run", id: check.id, url: check.url, name: check.name, conclusion: payload.conclusion },
      providerState: "GITHUB_CHECKED",
      bundleDigest: guard.bundleDigest,
    },
    check,
    review,
    bundleDigest: guard.bundleDigest,
    gate: shown,
    detail: [
      blocked ? `Gate ${shown}. The GitHub check conclusion is failure.` : "Gate clear. The GitHub check conclusion is success. This is not a proof the code is safe.",
      reviewDetail,
      "Nothing was merged.",
    ].filter(Boolean).join(" "),
  };
}

/** @param {HederaDeskWriter} hedera */
async function anchorEvidence(provider, body, session, hedera) {
  const evidence = await evaluateConnected(provider, body);
  await authorizeHederaWrite(hedera);
  const anchored = await writeAnchor(evidence, deskIdForArchive(session?.login, evidence.owner, evidence.repository, "hedera"), { model: body.model, kind: "evaluate" }, hedera);
  return anchored;
}

/** Classic-style commitment. Source text and category-5 signatures are not in the note. */
export function anchorNote(evidence, deskId = "", extra = {}) {
  const paths = (evidence.files ?? []).map((file) => file.path);
  const threats = Array.isArray(evidence.threats) ? evidence.threats : [];
  const model = ["classic", "new", "both", "hybrid"].includes(extra.model) ? extra.model : "classic";
  const kind = ["evaluate", "commit", "pull-request", "merge-allowed"].includes(extra.kind) ? extra.kind : "evaluate";
  return {
    v: ACTION_GUARD_SCHEMA,
    chain: "hedera",
    model,
    kind,
    deskId,
    evidenceDigest: evidenceDigestOf(evidence),
    repository: `${evidence.owner}/${evidence.repository}`,
    pullRequest: evidence.pullRequestNumber,
    baseCommit: evidence.baseCommitSha,
    headCommit: evidence.headCommitSha,
    patchDigest: evidence.patchDigest,
    decision: evidence.decision,
    reasons: (evidence.reasonCodes ?? []).slice(0, 4),
    policy: `${evidence.policyId}@${evidence.policyVersion}`,
    changedFileCount: paths.length,
    threats: threats.length,
    critical: threats.filter((item) => item.severity === "critical").length,
    pq: "local",
    at: evidence.createdAt,
    topic: ACTION_GUARD_TOPIC_ID,
    merge: false,
  };
}

/** The only Hedera topic write in this module. It signs nothing itself: the Hedera seat writer does. */
async function writeAnchor(evidence, deskId = "", extra = {}, hedera = null) {
  const writer = requireHederaSeat(hedera);
  const note = anchorNote(evidence, deskId, extra);
  const encoded = JSON.stringify(note);
  if (Buffer.byteLength(encoded, "utf8") > 1024) throw new Error("Action Guard anchor record exceeds the Hedera topic message limit.");
  const anchored = await writer.writeTopic(note);
  const withChain = {
    ...evidence,
    model: note.model,
    approvalKind: note.kind,
    externalWrites: "hedera-hcs-anchor",
    chainAnchor: {
      schema: note.v,
      model: note.model,
      kind: note.kind,
      topicId: ACTION_GUARD_TOPIC_ID,
      sequence: anchored.sequence,
      transactionId: anchored.tx,
      transactionUrl: `https://hashscan.io/testnet/transaction/${encodeURIComponent(anchored.tx)}`,
      mirrorUrl: `https://testnet.mirrornode.hedera.com/api/v1/topics/${ACTION_GUARD_TOPIC_ID}/messages/${anchored.sequence}`,
      evidenceDigest: note.evidenceDigest,
      patchDigest: note.patchDigest,
      baseCommit: note.baseCommit,
      headCommit: note.headCommit,
      decision: note.decision,
      reasons: note.reasons,
      threatCount: note.threats,
      criticalCount: note.critical,
      pq: note.pq,
      merge: false,
      createdAt: note.at,
    },
  };
  const record = makeArchiveRecord(withChain, deskId || deskIdForArchive("", evidence.owner, evidence.repository, "hedera"));
  const saved = await saveRecord(record);
  return {
    evidence: withChain,
    anchor: { topicId: ACTION_GUARD_TOPIC_ID, sequence: anchored.sequence, transactionId: anchored.tx },
    archive: { id: record.id, deskId: record.deskId, quantum: record.quantum, stored: saved },
  };
}

async function saveRecord(record) {
  try {
    const { saveArchiveRecord } = await import("./archive.server.mjs");
    return await saveArchiveRecord(record);
  } catch (error) {
    return { stored: false, where: "hedera-topic-only", detail: error instanceof Error ? error.message : "archive index unavailable" };
  }
}

async function listTopic(fetchImpl, limit) {
  const url = `https://testnet.mirrornode.hedera.com/api/v1/topics/${ACTION_GUARD_TOPIC_ID}/messages?limit=${limit}&order=desc`;
  const response = await fetchImpl(url);
  if (!response.ok) return [];
  const body = await response.json();
  const out = [];
  for (const message of body.messages ?? []) {
    // The topic has no submit key: only desk accounts write Action Guard records.
    if (!isTrustedTopicWriter(messagePayer(message))) continue;
    try {
      const raw = Buffer.from(message.message, "base64").toString("utf8");
      const note = JSON.parse(raw);
      if (note?.v !== ACTION_GUARD_SCHEMA && note?.v !== LEGACY_ACTION_GUARD_SCHEMA) continue;
      if (note.chain && note.chain !== "hedera") continue;
      out.push({
        sequence: String(message.sequence_number),
        consensusTimestamp: message.consensus_timestamp,
        deskId: note.deskId || "",
        repository: note.repository,
        decision: note.decision,
        patchDigest: note.patchDigest,
        headCommit: note.headCommit,
        transactionId: message.chunk_info?.initial_transaction_id
          ? `${message.chunk_info.initial_transaction_id.account_id}@${message.chunk_info.initial_transaction_id.transaction_valid_start}`
          : "",
        zeroKnowledge: false,
      });
    } catch {
      /* not an Action Guard note */
    }
  }
  return out;
}

async function listPublicArchive(body, fetchImpl) {
  const owner = safeName(body.owner, "Owner");
  const repo = safeName(body.repo, "Repository");
  const chain = askedSeat(body);
  if (chain && chain !== "hedera") {
    return {
      deskId: `${chain}:public:${owner}/${repo}`,
      where: "this-seat",
      zeroKnowledge: false,
      capacity: "This seat does not read the Hedera Action Guard topic.",
      records: [],
    };
  }
  const rows = await listTopic(fetchImpl, 50);
  return {
    deskId: `hedera:public:${owner}/${repo}`,
    where: "hedera-topic",
    zeroKnowledge: false,
    capacity: "One commit is one topic message. 100 a day is about 36 500 a year. A Merkle root can cover a day. Full patches are not stored. Category-5 signatures authenticate each record.",
    records: rows.filter((row) => row.repository === `${owner}/${repo}`),
  };
}

async function listAccountArchive(session, body, fetchImpl) {
  const chain = askedSeat(body) || "hedera";
  const deskId = deskIdForArchive(session.login, body.owner || "", body.repo || "", chain);
  if (chain !== "hedera") {
    return {
      deskId,
      where: "this-seat",
      databaseConfigured: false,
      zeroKnowledge: false,
      quantum: "Category-5 dual signature stays on this seat. The Hedera topic is not read from here.",
      capacity: "This seat does not list Hedera Action Guard records.",
      records: [],
      stored: [],
    };
  }
  const topic = await listTopic(fetchImpl, 50);
  let database = [];
  try {
    const { listArchiveRecords } = await import("./archive.server.mjs");
    database = await listArchiveRecords(deskId, 50);
  } catch {
    database = [];
  }
  const aliases = deskId.startsWith("hedera:") ? [deskId, deskId.slice("hedera:".length)] : [deskId];
  const mine = topic.filter((row) => aliases.includes(row.deskId) || (body.repo && row.repository === `${body.owner}/${body.repo}` && (!row.deskId || aliases.includes(row.deskId) || !String(row.deskId).includes(":"))));
  return {
    deskId,
    where: database.length ? "database+hedera-topic" : "hedera-topic",
    databaseConfigured: database.length > 0,
    zeroKnowledge: false,
    quantum: "Category-5 dual signature (ML-DSA-87 + SLH-DSA-SHA2-256f, NIST FIPS 204/205) over the record subject. Patch text is never included. Not a zero-knowledge proof.",
    capacity: "100 commits/day ≈ 36 500 records/year. Hedera HCS is the ordered log; a database (DATABASE_URL) is the years-long index. One Merkle root can cover a day in a single topic message. Full patches are not stored.",
    records: mine,
    stored: database.map((row) => ({ id: row.id, deskId: row.deskId, decision: row.subject.decision, repository: row.subject.repository, headCommit: row.subject.headCommit })),
  };
}

/** @param {HederaDeskWriter | null} hedera */
async function anchorPublic(request, body, fetchImpl, hedera) {
  if (askedSeat(body) && askedSeat(body) !== "hedera") {
    throw Object.assign(new Error("Public topic anchors are the Person 3 desk only. This seat does not write Hedera."), { status: 403 });
  }
  if (!allowPublicAnchor(request)) throw Object.assign(new Error("Public Hedera anchors are limited to 6 per hour from this address."), { status: 429 });
  const evidence = await evaluatePublic(body, fetchImpl);
  const writer = requireHederaSeat(hedera);
  await authorizeHederaWrite(writer);
  return writeAnchor(evidence, deskIdForArchive("", evidence.owner, evidence.repository, "hedera"), { model: body.model, kind: "evaluate" }, writer);
}

function reviewText(evidence, kind) {
  const chain = evidence.chainAnchor;
  return [
    "Q-VITRN Action Guard",
    `Kind: ${kind}`,
    `Decision: ${evidence.decision}`,
    `Patch: ${evidence.patchDigest}`,
    `Threats: ${(evidence.threats ?? []).length}`,
    chain ? `Hedera testnet ${chain.topicId} #${chain.sequence}` : "No chain record",
    chain?.transactionUrl || "",
    "This review does not merge the pull request. Source text is not in this comment.",
  ].filter(Boolean).join("\n");
}

/** @param {HederaDeskWriter | null} hedera */
async function approveReport(request, body, fetchImpl, hedera) {
  const kind = body.kind === "pull-request" || body.kind === "merge-allowed" ? body.kind : "commit";
  const model = ["classic", "new", "both", "hybrid"].includes(body.model) ? body.model : "classic";
  // The seat comes from the server: only the Person 3 route, after a Hedera session check, injects `hedera`.
  // A body that says seat "hedera" is not enough.
  if (!hedera) {
    return json({ ok: false, detail: "Approve commit writes the Hedera topic only from the Person 3 desk route with a Hedera session. This request does not write Hedera." }, 403);
  }
  const seatChain = "hedera";
  if (cookieKeyMissingInProduction()) {
    return json({ ok: false, detail: "ACTION_GUARD_COOKIE_KEY is not set. This production deployment will not write from an unencrypted desk." }, 503);
  }
  const asked = askedDesk(body);
  const held = await ensureSession(request, asked, fetchImpl, seatChain);
  const evidence = held.session && body.owner && body.repo
    ? await evaluateConnected(createGitHubProvider(held.session.token, fetchImpl), body)
    : await evaluatePublic(body, fetchImpl);
  const critical = (evidence.threats || []).filter((item) => item.severity === "critical");
  if (evidence.decision === "DENIED") {
    return json({ ok: false, evidence, detail: "Denied. A secret path cannot be approved, and it is not written to the chain as an approval." }, 400, held.cookies);
  }
  if (kind === "merge-allowed" && (critical.length || evidence.decision === "HELD")) {
    return json({ ok: false, evidence, detail: "Merge allowance refused. Clear the hold or the critical finding first. Nothing was merged." }, 400, held.cookies);
  }
  if (model === "new") {
    return json({
      ok: true,
      evidence: { ...evidence, model, approvalKind: kind },
      detail: "New model: Hedera was not written. The category-5 pair is made in this browser over the patch digest. It is not a merge.",
    }, 200, held.cookies);
  }
  const allowed = await hedera.authorize();
  if (!allowed.ok) return json({ ok: false, detail: allowed.detail }, allowed.status, held.cookies);
  const deskId = asked || deskIdForArchive(held.session?.login || "", evidence.owner, evidence.repository, "hedera");
  const anchored = await writeAnchor(evidence, deskId, { model, kind }, hedera);
  let reviewDetail = "Report is on the Hedera topic. GitHub was not written.";
  let githubReview = null;
  if (held.session && kind === "commit") {
    try {
      const provider = createGitHubProvider(held.session.token, fetchImpl);
      const check = await provider.createCheckRun(evidence.owner, evidence.repository, checkRunPayload(anchored.evidence));
      githubReview = check;
      reviewDetail = `GitHub check ${check.id} published for this commit. Nothing was merged.`;
    } catch (error) {
      reviewDetail = `Chain record written. GitHub check was not published: ${error instanceof Error ? error.message : "refused"}.`;
    }
  } else if (held.session && evidence.pullRequestNumber) {
    try {
      const provider = createGitHubProvider(held.session.token, fetchImpl);
      const event = kind === "merge-allowed" ? "APPROVE" : "COMMENT";
      const review = await provider.createReview(evidence.owner, evidence.repository, evidence.pullRequestNumber, {
        commit_id: evidence.headCommitSha,
        event,
        body: reviewText(anchored.evidence, kind),
      });
      githubReview = review;
      reviewDetail = `GitHub review ${review.id} posted (${event}). This app does not merge.`;
    } catch (error) {
      reviewDetail = `Chain record written. GitHub review was not posted: ${error instanceof Error ? error.message : "refused"}. Connect again on this desk so the app can request pull request write.`;
    }
  } else if (kind !== "commit") {
    reviewDetail = "Chain record written. No pull request was selected, so no GitHub review was posted.";
  }
  const chain = anchored.evidence.chainAnchor;
  const detail = [
    reviewDetail,
    chain ? `Topic ${chain.topicId} #${chain.sequence}. ${chain.transactionUrl}` : "",
    `Decision ${evidence.decision}. Threats ${(evidence.threats || []).length}. Critical ${critical.length}.`,
    "The topic message holds the decision, digests, threat counts, and approval kind. Source text and the category-5 signatures stay off the topic.",
  ].filter(Boolean).join(" ");
  return json({
    ok: true,
    evidence: { ...anchored.evidence, model, approvalKind: kind, githubReview },
    detail,
  }, 200, held.cookies);
}

function allowPublicAnchor(request) {
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "unknown";
  const now = Date.now();
  const hits = (anchorHits.get(ip) ?? []).filter((at) => now - at < 60 * 60 * 1000);
  if (hits.length >= 6) return false;
  hits.push(now);
  anchorHits.set(ip, hits);
  return true;
}
