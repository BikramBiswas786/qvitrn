// @ts-nocheck
import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import {
  analyzeThreats,
  applyEvidence,
  buildEvidence,
  canonicalPatch,
  checkRunPayload,
  checkTitle,
  classifyPath,
  conclusionFor,
  decidePolicy,
  githubCheckConclusion,
  patchDigestOf,
  staleReasons,
  stricterDecision,
} from "./live.mjs";
import { createGitHubProvider } from "./github.mjs";
import { handleActionGuard, anchorNote } from "./http.mjs";
import { openPayload, sealPayload, verifyGithubSignature } from "./session.mjs";

const base = {
  provider: "github",
  owner: "ada",
  repository: "ledger",
  visibility: "private",
  baseRef: "master",
  headRef: "ag-safe",
  baseCommitSha: "a".repeat(40),
  headCommitSha: "b".repeat(40),
  pullRequestNumber: 7,
  createdAt: "2026-11-15T00:00:00.000Z",
};

function file(path, patch, blobSha = "abc") {
  return { path, status: "modified", blobSha, patch };
}

test("secret paths are denied and their patch text is not hashed", () => {
  for (const path of ["secrets/deploy.pem", "src/id_rsa.key", ".env", "config/.env.local", "credentials.production", "ops/service-account-prod.json", "keys/store.p12"]) {
    assert.equal(classifyPath(path), "secret", path);
  }
  assert.equal(classifyPath(".github/workflows/ci.yml"), "workflow");
  assert.equal(classifyPath("Dockerfile"), "workflow");
  assert.equal(classifyPath("src/receipt.ts"), "ordinary");
  const secret = buildEvidence({ ...base, files: [file("secrets/deploy.pem", "-----BEGIN PRIVATE KEY-----\nREAL\n")] });
  assert.equal(secret.decision, "DENIED");
  assert.deepEqual(secret.reasonCodes, ["SECRET_PATH_PROHIBITED"]);
  assert.equal(JSON.stringify(secret).includes("REAL"), false);
  assert.equal(secret.files[0].contentOmitted, true);
  const hashed = canonicalPatch({ ...base, files: [file("secrets/deploy.pem", "REAL")] });
  const other = canonicalPatch({ ...base, files: [file("secrets/deploy.pem", "DIFFERENT BUT OMITTED")] });
  assert.equal(patchDigestOf(hashed), patchDigestOf(other));
  const changedSha = canonicalPatch({ ...base, files: [{ path: "secrets/deploy.pem", status: "modified", blobSha: "def", patch: "REAL" }] });
  assert.notEqual(patchDigestOf(hashed), patchDigestOf(changedSha));
});

test("critical model-supply-chain diffs are held and secret text is still omitted", () => {
  const held = decidePolicy([file("train.py", "model = AutoModel.from_pretrained(repo, trust_remote_code=True)\n")]);
  assert.equal(held.decision, "HELD");
  assert.ok(held.reasonCodes.includes("AI_THREAT_CRITICAL"));
  assert.ok(held.reasonCodes.includes("HF_TRUST_REMOTE_CODE"));
  const high = analyzeThreats([file("pkg.json", '{ "scripts": { "postinstall": "node x.js" } }\n')]);
  assert.equal(high[0].id, "INSTALL_HOOK");
  const evidence = buildEvidence({ ...base, files: [file("secrets/deploy.pem", "REAL KEY")] });
  assert.equal(evidence.decision, "DENIED");
  assert.equal(JSON.stringify(evidence.threats).includes("REAL"), false);
});

test("workflow is held, ordinary is proposed, one byte changes the digest", () => {
  const held = decidePolicy([file(".github/workflows/ci.yml", "name: ci\n")]);
  assert.equal(held.decision, "HELD");
  assert.deepEqual(held.reasonCodes, ["WORKFLOW_REQUIRES_MAINTAINER"]);
  const ordinary = buildEvidence({ ...base, files: [file("src/receipt.ts", "export const receipt = 1;\n")] });
  assert.equal(ordinary.decision, "PROPOSED");
  assert.equal(ordinary.decision === "MOCK_STAGED", false);
  const flipped = buildEvidence({ ...base, files: [file("src/receipt.ts", "export const receipt = 2;\n")] });
  assert.notEqual(ordinary.patchDigest, flipped.patchDigest);
  assert.deepEqual(staleReasons(ordinary, flipped), ["PATCH_DIGEST_MISMATCH"]);
});

test("a new head, base, policy, trust root, approver set, or expiry marks the old result stale", () => {
  const first = buildEvidence({ ...base, files: [file("src/receipt.ts", "a\n")], trustRootFingerprint: null });
  const nextHead = { ...first, headCommitSha: "c".repeat(40) };
  assert.deepEqual(staleReasons(first, nextHead), ["HEAD_COMMIT_CHANGED"]);
  assert.ok(staleReasons(first, { ...first, baseCommitSha: "d".repeat(40) }).includes("BASE_COMMIT_CHANGED"));
  assert.ok(staleReasons(first, { ...first, policyVersion: "private-policy-v2" }).includes("POLICY_VERSION_CHANGED"));
  const pinned = { ...first, trustRootFingerprint: "aa" };
  assert.ok(staleReasons(pinned, { ...pinned, trustRootFingerprint: "bb" }).includes("TRUST_ROOT_FAILURE"));
  assert.ok(staleReasons({ ...first, approverIds: ["mina"] }, { ...first, approverIds: ["ada"] }).includes("UNAUTHORIZED_APPROVER"));
  assert.ok(staleReasons({ ...first, expiresAt: "2020-01-01T00:00:00.000Z" }, first).includes("EVIDENCE_EXPIRED"));
  assert.deepEqual(staleReasons(first, { ...first }), []);
});

test("untrusted key, missing category-5 signature, and a one-of-three FROST quorum fail closed", () => {
  const evidence = buildEvidence({ ...base, files: [file("src/receipt.ts", "ok\n")] });
  const trust = applyEvidence(evidence, { trustOk: false, pqOk: true, frostOk: true, frostParticipants: 2, trustRootFingerprint: "owner" });
  assert.equal(trust.decision, "FAILED");
  assert.deepEqual(trust.reasonCodes, ["TRUST_ROOT_FAILURE"]);
  const pq = applyEvidence(evidence, { trustOk: true, pqOk: false, frostOk: true, frostParticipants: 2 });
  assert.equal(pq.decision, "FAILED");
  assert.deepEqual(pq.reasonCodes, ["PQ_SIGNATURE_FAILURE"]);
  assert.match(checkTitle(pq), /ML-DSA-87/);
  const frost = applyEvidence(evidence, { trustOk: true, pqOk: true, frostOk: false, frostParticipants: 1 });
  assert.equal(frost.decision, "FAILED");
  assert.deepEqual(frost.reasonCodes, ["FROST_QUORUM_INCOMPLETE"]);
  const passed = applyEvidence(evidence, { trustOk: true, pqOk: true, frostOk: true, frostParticipants: 2, trustRootFingerprint: "owner" });
  assert.equal(passed.decision, "PASSED");
  assert.equal(passed.mlDsa87Status, "verified");
  const denied = buildEvidence({ ...base, files: [file("secrets/deploy.pem", "nope")] });
  assert.equal(applyEvidence(denied, { trustOk: true, pqOk: true, frostOk: true, frostParticipants: 2 }).decision, "DENIED");
});

test("check run payload names the decision and never carries a mock state", () => {
  const evidence = buildEvidence({ ...base, files: [file(".github/workflows/ci.yml", "name: ci\n")] });
  const payload = checkRunPayload(evidence);
  assert.equal(payload.name, "Q-VITRN Action Guard");
  assert.equal(payload.head_sha, base.headCommitSha);
  assert.equal(payload.conclusion, "action_required");
  assert.match(payload.output.title, /HELD — \.github\/workflows\/ci.yml/);
  assert.equal(conclusionFor("DENIED"), "failure");
  assert.equal(conclusionFor("PROPOSED"), "neutral");
  assert.equal(payload.output.summary.includes("MOCK_STAGED"), false);
  assert.equal(stricterDecision("PROPOSED", "HELD"), "HELD");
  assert.equal(stricterDecision("DENIED", "PROPOSED"), "DENIED");
  assert.equal(stricterDecision("FAILED", "PROPOSED"), "FAILED");
  assert.equal(githubCheckConclusion("HELD"), "failure");
  assert.equal(githubCheckConclusion("DENIED"), "failure");
  assert.equal(githubCheckConclusion("PROPOSED"), "success");
});

test("github provider strips secret patches and does not echo the token", async () => {
  const token = "ghs_secret_token_value";
  /** @type {string[]} */
  const seen = [];
  const fetchImpl = async (url, options) => {
    seen.push(String(url));
    assert.equal(options.headers.authorization, `Bearer ${token}`);
    if (String(url).includes("/compare/")) {
      return {
        ok: true,
        text: async () => JSON.stringify({
          base_commit: { sha: "a".repeat(40) },
          status: "ahead",
          commits: [{ sha: "b".repeat(40) }],
          files: [
            { filename: "secrets/deploy.pem", status: "modified", sha: "111", patch: "PRIVATE-MATERIAL" },
            { filename: "src/receipt.ts", status: "modified", sha: "222", patch: "export const n = 1;\n" },
          ],
        }),
      };
    }
    return { ok: false, status: 403, text: async () => JSON.stringify({ message: `bad ${token}` }) };
  };
  const provider = createGitHubProvider(token, fetchImpl);
  const compared = await provider.getCompare("ada", "ledger", "master", "ag-safe");
  assert.equal(compared.headCommitSha, "b".repeat(40));
  assert.equal(compared.files[0].patch, "");
  assert.equal(compared.files[0].contentOmitted, true);
  assert.equal(compared.files[1].patch.includes("export"), true);
  await assert.rejects(() => provider.getRepository("ada", "missing"), (error) => {
    assert.equal(String(error.message).includes(token), false);
    assert.match(error.message, /\[redacted\]/);
    return true;
  });
  assert.equal(seen.some((url) => url.includes(token)), false);
});

test("session seal round-trips only with the cookie key that sealed it", { concurrency: false }, () => {
  const previous = process.env.ACTION_GUARD_COOKIE_KEY;
  delete process.env.ACTION_GUARD_COOKIE_KEY;
  const raw = sealPayload({ token: "ghs_one", exp: 10 });
  assert.equal(raw.startsWith("raw."), true);
  assert.equal(openPayload(raw).token, "ghs_one");
  process.env.ACTION_GUARD_COOKIE_KEY = "test-key";
  const sealed = sealPayload({ token: "ghs_two", exp: 11 });
  assert.equal(sealed.startsWith("v1."), true);
  assert.equal(sealed.includes("ghs_two"), false);
  assert.equal(openPayload(sealed).token, "ghs_two");
  process.env.ACTION_GUARD_COOKIE_KEY = "other-key";
  assert.equal(openPayload(sealed), null);
  if (previous == null) delete process.env.ACTION_GUARD_COOKIE_KEY;
  else process.env.ACTION_GUARD_COOKIE_KEY = previous;
});

test("webhook signature, replay, and browser origin are enforced", { concurrency: false }, async () => {
  const previous = process.env.ACTION_GUARD_WEBHOOK_SECRET;
  process.env.ACTION_GUARD_WEBHOOK_SECRET = "hook-secret";
  const body = JSON.stringify({ zen: "test" });
  const sig = `sha256=${createHmac("sha256", "hook-secret").update(body).digest("hex")}`;
  assert.equal(verifyGithubSignature("hook-secret", body, sig), true);
  assert.equal(verifyGithubSignature("hook-secret", body, sig.replace("a", "b")), false);
  const delivery = "123e4567-e89b-12d3-a456-426614174000";
  const hookRequest = () => new Request("https://qvitrn.vercel.app/api/action-guard", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-github-event": "pull_request",
      "x-hub-signature-256": sig,
      "x-github-delivery": delivery,
    },
    body,
  });
  const first = await handleActionGuard(hookRequest());
  assert.equal(first.status, 202);
  const replay = await handleActionGuard(hookRequest());
  assert.equal(replay.status, 401);
  const cross = await handleActionGuard(new Request("https://qvitrn.vercel.app/api/action-guard", {
    method: "POST",
    headers: { origin: "https://evil.example", "content-type": "application/json" },
    body: JSON.stringify({ op: "status" }),
  }));
  assert.equal(cross.status, 403);
  const status = await handleActionGuard(new Request("https://qvitrn.vercel.app/api/action-guard", {
    method: "POST",
    headers: { origin: "https://qvitrn.vercel.app", "content-type": "application/json" },
    body: JSON.stringify({ op: "status" }),
  }));
  const statusBody = await status.json();
  assert.equal(statusBody.connected, false);
  assert.equal(statusBody.automaticMerge, false);
  if (previous == null) delete process.env.ACTION_GUARD_WEBHOOK_SECRET;
  else process.env.ACTION_GUARD_WEBHOOK_SECRET = previous;
});

test("GitHub App manifest uses only valid least-privilege permissions", async () => {
  const response = await handleActionGuard(new Request("https://qvitrn.vercel.app/api/action-guard", {
    method: "POST",
    headers: { origin: "https://qvitrn.vercel.app", "content-type": "application/json" },
    body: JSON.stringify({ op: "connect-start", seat: "hedera" }),
  }));
  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.deepEqual(payload.manifest.default_permissions, {
    metadata: "read",
    contents: "read",
    pull_requests: "write",
    checks: "write",
  });
  assert.equal("workflows" in payload.manifest.default_permissions, false);
  assert.equal(payload.permissions.some((permission) => permission.startsWith("Workflows:")), false);
  assert.equal(payload.permissions.includes("Contents: read (including workflow files)"), true);
});

test("a comment is refused until GitHub is connected, for a public or a private repository", async () => {
  const response = await handleActionGuard(new Request("https://qvitrn.vercel.app/api/action-guard", {
    method: "POST",
    headers: { origin: "https://qvitrn.vercel.app", "content-type": "application/json" },
    body: JSON.stringify({ op: "post-comment", owner: "octocat", repo: "Hello-World", kind: "commit", seat: "midnight", deskId: "bikram/biswas" }),
  }));
  assert.equal(response.status, 401);
  const body = await response.json();
  assert.match(body.detail, /same comment/);
  assert.match(body.detail, /Nothing was posted/);
});

test("public evaluation refuses a bad name and a private 404 without calling a token", async () => {
  const bad = await handleActionGuard(new Request("https://qvitrn.vercel.app/api/action-guard", {
    method: "POST",
    headers: { origin: "https://qvitrn.vercel.app", "content-type": "application/json" },
    body: JSON.stringify({ op: "evaluate-public", owner: "ada/../x", repo: "ledger", base: "master", head: "main" }),
  }));
  assert.equal(bad.status, 400);
  /** @type {string[]} */
  const urls = [];
  const result = await handleActionGuard(new Request("https://qvitrn.vercel.app/api/action-guard", {
    method: "POST",
    headers: { origin: "https://qvitrn.vercel.app", "content-type": "application/json" },
    body: JSON.stringify({ op: "evaluate-public", owner: "ada", repo: "ledger", base: "master", head: "ag-safe" }),
  }), {
    fetch: async (url) => {
      urls.push(String(url));
      if (String(url).endsWith("/repos/ada/ledger")) {
        return { ok: false, status: 404, text: async () => JSON.stringify({ message: "Not Found" }) };
      }
      throw new Error(`unexpected ${url}`);
    },
  });
  assert.equal(result.status, 404);
  const payload = await result.json();
  assert.match(payload.detail, /private or does not exist/);
  assert.equal(urls.some((url) => url.includes("Authorization") || url.includes("token")), false);
});

test("the GitHub App manifest does not request workflows", async () => {
  const response = await handleActionGuard(new Request("https://qvitrn.vercel.app/api/action-guard", {
    method: "POST",
    headers: { origin: "https://qvitrn.vercel.app", "content-type": "application/json" },
    body: JSON.stringify({ op: "connect-start", seat: "hedera" }),
  }));
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.manifest.default_permissions.workflows, undefined);
  assert.deepEqual(body.manifest.default_permissions, {
    metadata: "read",
    contents: "read",
    pull_requests: "write",
    checks: "write",
  });
  assert.equal(body.permissions.some((line) => /workflow/i.test(line) && /write|read/.test(line) && line.startsWith("Workflows")), false);
});

test("anchor note is a classic commitment and carries no patch text", () => {
  const note = anchorNote({
    owner: "ada",
    repository: "ledger",
    pullRequestNumber: 3,
    baseCommitSha: "a".repeat(40),
    headCommitSha: "b".repeat(40),
    patchDigest: "sha384:" + "ab".repeat(48),
    decision: "DENIED",
    reasonCodes: ["SECRET_PATH_PROHIBITED"],
    policyId: "private-policy",
    policyVersion: "private-policy-v1",
    createdAt: "2026-11-15T00:00:00.000Z",
    files: [{ path: "secrets/deploy.pem", patch: "-----BEGIN PRIVATE KEY-----\nsecret" }],
  });
  const text = JSON.stringify(note);
  assert.equal(note.model, "classic");
  assert.equal(note.v, "qv-action-guard-anchor@2");
  assert.equal(text.includes("BEGIN"), false);
  assert.equal(text.includes("secret"), false);
  assert.equal(note.changedFileCount, 1);
});

test("public anchor refuses a missing origin and a private repository before any chain write", async () => {
  const missing = await handleActionGuard(new Request("https://qvitrn.vercel.app/api/action-guard", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ op: "anchor-public", owner: "ada", repo: "ledger", base: "main", head: "agent/keys" }),
  }));
  assert.equal(missing.status, 403);
  const refused = await handleActionGuard(new Request("https://qvitrn.vercel.app/api/action-guard", {
    method: "POST",
    headers: { origin: "https://qvitrn.vercel.app", "content-type": "application/json" },
    body: JSON.stringify({ op: "anchor-public", owner: "ada", repo: "ledger", base: "main", head: "agent/keys" }),
  }), {
    fetch: async (url) => {
      if (String(url).endsWith("/repos/ada/ledger")) return { ok: false, status: 404, text: async () => JSON.stringify({ message: "Not Found" }) };
      throw new Error(`unexpected ${url}`);
    },
  });
  assert.equal(refused.status, 404);
});

test("a GitHub connection sealed to one repository is invisible to another", async () => {
  const sealed = sealPayload({
    token: "ghs_test",
    exp: Date.now() + 60_000,
    login: "ada",
    installationId: 1,
    deskId: "ada/ledger",
  });
  const headers = {
    origin: "https://qvitrn.vercel.app",
    "content-type": "application/json",
    cookie: `ag_gh_ada_ledger=${sealed}`,
  };
  const ask = (deskId) => handleActionGuard(new Request("https://qvitrn.vercel.app/api/action-guard", {
    method: "POST",
    headers,
    body: JSON.stringify({ op: "status", deskId }),
  }));
  const other = await (await ask("ada/other")).json();
  assert.equal(other.connected, false);
  assert.equal(other.account, "");
  const bare = await (await ask("")).json();
  assert.equal(bare.connected, false);
  assert.equal(bare.account, "");
  const mine = await (await ask("ada/ledger")).json();
  assert.equal(mine.connected, true);
  assert.equal(mine.account, "ada");
  const repos = await handleActionGuard(new Request("https://qvitrn.vercel.app/api/action-guard", {
    method: "POST",
    headers,
    body: JSON.stringify({ op: "repos", deskId: "ada/other" }),
  }));
  assert.equal(repos.status, 401);
  const reposBody = await repos.json();
  assert.equal(reposBody.account, "");
  assert.equal(JSON.stringify(reposBody).includes("ada"), false);
});

