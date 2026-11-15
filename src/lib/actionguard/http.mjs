/**
 * HTTP surface for Action Guard repository mode.
 * Tokens stay in httpOnly cookies. Responses never include them.
 * Check runs are opt-in. Nothing here merges or deploys.
 */
import { createPrivateKey } from "node:crypto";
import { SignJWT } from "jose";
import { buildEvidence, checkRunPayload, evidenceDigestOf, patchDigestOf, staleReasons } from "./live.mjs";
import { createGitHubProvider, safeName, safeRef } from "./github.mjs";
import { cookieHeader, newState, openPayload, readCookie, sealPayload, tokenStorageMode, verifyGithubSignature } from "./session.mjs";
import { deskIdForArchive, makeArchiveRecord } from "./archive.mjs";
import { normalizeRepo } from "./lead.mjs";

const APP_COOKIE = "ag_app";
const STATE_COOKIE = "ag_state";
const DESK_COOKIE = "ag_desk";
const COOKIE_PATH = "/api/action-guard";

function tokenCookieName(deskId: string) {
  if (!deskId) return "ag_gh";
  const safe = deskId.replace(/[^a-zA-Z0-9]/g, "_").slice(0, 48);
  return `ag_gh_${safe}`;
}
const ACTION_GUARD_TOPIC_ID = process.env.ACTION_GUARD_TOPIC_ID || "0.0.11345042";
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

function sessionOf(request, deskId = "") {
  const name = tokenCookieName(deskId);
  const raw = readCookie(request.headers.get("cookie") ?? "", name);
  const payload = openPayload(raw);
  if (!payload?.token || !payload.exp || payload.exp <= Date.now()) return null;
  if (deskId && payload.deskId && payload.deskId !== deskId) return null;
  return payload;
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
      pull_requests: "read",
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
 * @param {Request} request
 * @param {{ fetch?: typeof fetch }} [deps]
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
    return await handleOp(request, body, fetchImpl);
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
    const bound = normalizeRepo(decodeURIComponent(readCookie(request.headers.get("cookie") ?? "", DESK_COOKIE) || ""));
    const sealed = sealPayload({
      token: tokenBody.token,
      exp,
      login: installationBody.account?.login ?? "",
      installationId: Number(installation),
      deskId: bound,
    });
    const maxAge = Math.max(60, Math.floor((exp - Date.now()) / 1000) - 60);
    const cookies = [
      cookieHeader(tokenCookieName(bound), sealed, { maxAge, path: COOKIE_PATH, secure }),
      cookieHeader(APP_COOKIE, "", { maxAge: 0, path: COOKIE_PATH, secure }),
      cookieHeader(DESK_COOKIE, "", { maxAge: 0, path: COOKIE_PATH, secure }),
    ];
    return redirect("/action-guard/desk?connected=1", cookies);
  }
  return text("Action Guard repository API. Connect from the Action Guard page.", 200);
}

function askedDesk(body) {
  return normalizeRepo(body?.deskId || "");
}

function sessionMatches(session, body) {
  const asked = askedDesk(body);
  return Boolean(session && asked && session.deskId === asked);
}

/** @param {Request} request @param {any} body @param {typeof fetch} fetchImpl */
async function handleOp(request, body, fetchImpl) {
  const secure = publicOrigin(request).startsWith("https:");
  const origin = publicOrigin(request);
  if (body.op === "status") {
    const asked = askedDesk(body);
    const session = sessionOf(request, asked);
    const mine = Boolean(session && (!asked || session.deskId === asked));
    return json({
      ok: true,
      connected: mine,
      provider: mine ? "github" : "none",
      account: mine ? session.login ?? "" : "",
      deskId: mine ? session.deskId : "",
      tokenStorage: tokenStorageMode(),
      encryptedCookie: tokenStorageMode() === "aes-256-gcm",
      permissions: ["metadata:read", "contents:read", "pull_requests:read", "checks:write"],
      secrets: "not requested",
      externalWrites: "check-run-only",
      automaticMerge: false,
      automaticDeployment: false,
      detail: mine
        ? "GitHub is connected for this repository desk only. The token is not in the page. It stays until you disconnect this desk or the installation token expires."
        : "No repository is connected on this desk.",
    });
  }
  if (body.op === "connect-start") {
    const state = newState();
    const cookies = [cookieHeader(STATE_COOKIE, state, { maxAge: 15 * 60, path: COOKIE_PATH, secure })];
    if (body.deskId != null && String(body.deskId) !== "") {
      const deskId = normalizeRepo(body.deskId);
      if (!deskId) return json({ ok: false, detail: "The desk must be a repository, written as owner/name." }, 400);
      cookies.push(cookieHeader(DESK_COOKIE, encodeURIComponent(deskId), { maxAge: 15 * 60, path: COOKIE_PATH, secure }));
    }
    return json({
      ok: true,
      action: `https://github.com/settings/apps/new?state=${encodeURIComponent(state)}`,
      manifest: manifestFor(origin, state),
      permissions: [
        "Contents: read (including workflow files)",
        "Pull requests: read",
        "Checks: write — only when you publish a result",
        "Metadata: read",
        "Secrets: none",
        "Administration: none",
        "Deployments: none",
      ],
    }, 200, cookies);
  }
  if (body.op === "disconnect") {
    const asked = askedDesk(body);
    const session = sessionOf(request, asked);
    if (session && asked && session.deskId !== asked) {
      return json({ ok: false, detail: "Nothing was disconnected on this desk." }, 403);
    }
    const cookies = [
      cookieHeader(tokenCookieName(asked || session?.deskId || ""), "", { maxAge: 0, path: COOKIE_PATH, secure }),
      cookieHeader(APP_COOKIE, "", { maxAge: 0, path: COOKIE_PATH, secure }),
      cookieHeader(STATE_COOKIE, "", { maxAge: 0, path: COOKIE_PATH, secure }),
      cookieHeader(DESK_COOKIE, "", { maxAge: 0, path: COOKIE_PATH, secure }),
    ];
    return json({ ok: true, connected: false, detail: "Disconnected on this desk. GitHub may still list the app until you delete it." }, 200, cookies);
  }
  if (body.op === "evaluate-public") return json({ ok: true, evidence: await evaluatePublic(body, fetchImpl) });
  if (body.op === "anchor-public") return json({ ok: true, ...(await anchorPublic(request, body, fetchImpl)) });
  if (body.op === "archive-public") return json({ ok: true, ...(await listPublicArchive(body, fetchImpl)) });
  const asked = askedDesk(body);
  const session = sessionOf(request, asked);
  if (!session || (asked && session.deskId !== asked)) {
    return json({ ok: false, connected: false, account: "", detail: "Connect GitHub on this repository desk first. No token was sent from the page." }, 401);
  }
  const provider = createGitHubProvider(session.token, fetchImpl);
  if (body.op === "repos") return json({ ok: true, account: session.login, repositories: await provider.listRepositories() });
  if (body.op === "branches") return json({ ok: true, branches: await provider.getBranches(body.owner, body.repo) });
  if (body.op === "pulls") return json({ ok: true, pulls: await provider.getPullRequests(body.owner, body.repo) });
  if (body.op === "evaluate") return json({ ok: true, evidence: await evaluateConnected(provider, body) });
  if (body.op === "publish-check") return json({ ok: true, ...(await publish(provider, body)) });
  if (body.op === "anchor-evidence") return json({ ok: true, ...(await anchorEvidence(provider, body, session)) });
  if (body.op === "archive") return json({ ok: true, ...(await listAccountArchive(session, body, fetchImpl)) });
  return json({ ok: false, detail: "Unknown operation." }, 400);
}

async function evaluatePublic(body, fetchImpl) {
  const owner = safeName(body.owner, "Owner");
  const repo = safeName(body.repo, "Repository");
  safeRef(body.base);
  safeRef(body.head);
  const provider = createGitHubProvider(null, fetchImpl);
  let meta;
  try {
    meta = await provider.getRepository(owner, repo);
  } catch (error) {
    if (error?.status === 404) {
      throw Object.assign(new Error("That repository is not public, or it does not exist. Connect GitHub to read a private repository."), { status: 404 });
    }
    throw error;
  }
  if (meta.private) {
    throw Object.assign(new Error("This repository is private. Connect GitHub. It was not read."), { status: 404 });
  }
  return finishEvidence(provider, { ...body, owner, repo, visibility: "public", providerName: "public-github" });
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
  const evidence = await evaluateConnected(provider, body);
  if (evidence.decision === "MOCK_STAGED") throw new Error("Refusing to publish a mock state.");
  const payload = checkRunPayload(evidence);
  const check = await provider.createCheckRun(evidence.owner, evidence.repository, payload);
  return {
    evidence: {
      ...evidence,
      externalWrites: "check-run",
      postcondition: { type: "github-check-run", id: check.id, url: check.url, name: check.name },
      providerState: "GITHUB_CHECKED",
    },
    check,
  };
}

async function anchorEvidence(provider, body, session) {
  const evidence = await evaluateConnected(provider, body);
  const anchored = await writeAnchor(evidence, deskIdForArchive(session?.login, evidence.owner, evidence.repository));
  return anchored;
}

/** Classic-style commitment only. New stays local. Source and secret text are not in the note. */
export function anchorNote(evidence, deskId = "") {
  const paths = evidence.files.map((file) => file.path);
  return {
    v: "qv-action-guard-anchor@1",
    model: "classic",
    deskId,
    evidenceDigest: evidenceDigestOf(evidence),
    repository: `${evidence.owner}/${evidence.repository}`,
    pullRequest: evidence.pullRequestNumber,
    baseCommit: evidence.baseCommitSha,
    headCommit: evidence.headCommitSha,
    patchDigest: evidence.patchDigest,
    decision: evidence.decision,
    reasons: evidence.reasonCodes,
    policy: `${evidence.policyId}@${evidence.policyVersion}`,
    changedFileCount: paths.length,
    changedPathsDigest: patchDigestOf(paths),
    createdAt: evidence.createdAt,
    chain: "hedera-testnet",
    topic: ACTION_GUARD_TOPIC_ID,
    zeroKnowledge: false,
  };
}

async function writeAnchor(evidence, deskId = "") {
  const { anchorTopic } = await import("../qvitrn/onboard.server");
  const note = anchorNote(evidence, deskId);
  const encoded = JSON.stringify(note);
  if (Buffer.byteLength(encoded, "utf8") > 1024) throw new Error("Action Guard anchor record exceeds the Hedera topic message limit.");
  const anchored = await anchorTopic(ACTION_GUARD_TOPIC_ID, note);
  const withChain = {
    ...evidence,
    externalWrites: "hedera-hcs-anchor",
    chainAnchor: {
      schema: note.v,
      model: "classic",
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
      createdAt: note.createdAt,
    },
  };
  const record = makeArchiveRecord(withChain, deskId || deskIdForArchive("", evidence.owner, evidence.repository));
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
    try {
      const raw = Buffer.from(message.message, "base64").toString("utf8");
      const note = JSON.parse(raw);
      if (note?.v !== "qv-action-guard-anchor@1") continue;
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
  const rows = await listTopic(fetchImpl, 50);
  return {
    deskId: `public:${owner}/${repo}`,
    where: "hedera-topic",
    zeroKnowledge: false,
    capacity: "One commit is one topic message. 100 a day is about 36 500 a year. A Merkle root can cover a day. Full patches are not stored. Category-5 signatures authenticate each record.",
    records: rows.filter((row) => row.repository === `${owner}/${repo}`),
  };
}

async function listAccountArchive(session, body, fetchImpl) {
  const deskId = deskIdForArchive(session.login, body.owner || "", body.repo || "");
  const topic = await listTopic(fetchImpl, 50);
  let database = [];
  try {
    const { listArchiveRecords } = await import("./archive.server.mjs");
    database = await listArchiveRecords(deskId, 50);
  } catch {
    database = [];
  }
  const mine = topic.filter((row) => row.deskId === deskId || (body.repo && row.repository === `${body.owner}/${body.repo}`));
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

async function anchorPublic(request, body, fetchImpl) {
  if (!allowPublicAnchor(request)) throw Object.assign(new Error("Public Hedera anchors are limited to 6 per hour from this address."), { status: 429 });
  const evidence = await evaluatePublic(body, fetchImpl);
  return writeAnchor(evidence, deskIdForArchive("", evidence.owner, evidence.repository));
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
