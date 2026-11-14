/**
 * Local synthetic ActionGuard core.
 * No network and no live repository write.
 * Mock-stage needs RFC 9591 FROST (secp256k1, key from a three-party FROST KeyGen, no single dealer) and ML-DSA-87 plus SLH-DSA-SHA2-256f.
 * SHA-384 is from @noble/hashes. demo_consistency_tag is not a production signature.
 */
import { sha384 as sha384Bytes } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { dealQuorum, signQuorum, verifyQuorum } from "./frost.mjs";
import { dealPq, signPq, verifyPq } from "./pq.mjs";
import { createTrustRoot, isPinned } from "../trust/trust.mjs";

export const STATES = [
  "PROPOSED",
  "DENIED",
  "HELD",
  "APPROVED",
  "STAGED",
  "CHECKS_PASSED",
  "MOCK_STAGED",
  "POSTCONDITION_FAILED",
  "RECOVERY_REQUESTED",
  "RECOVERED",
  "RECOVERY_BLOCKED",
];

const HIGH_RISK = [".github/workflows/", ".github/CODEOWNERS", "deploy/", "infra/"];
const DENY_PATH = ["secrets/", ".pem"];

export function sha384(value) {
  return bytesToHex(sha384Bytes(new TextEncoder().encode(String(value ?? ""))));
}

export function patchDigest(patch) {
  return `sha384:${sha384(String(patch ?? ""))}`;
}

export function evaluatePolicy(policy, proposal) {
  const paths = proposal.paths ?? [];
  if (policy.repositories && !policy.repositories.includes(proposal.repository)) {
    return { decision: "deny", ruleIds: ["repo-allowlist"], reasons: ["repository is not allowed"] };
  }
  if (policy.branches && !policy.branches.includes(proposal.branch)) {
    return { decision: "deny", ruleIds: ["branch-allowlist"], reasons: ["branch is not allowed"] };
  }
  if (Number(proposal.diffBytes ?? 0) > Number(policy.maxDiffBytes ?? Infinity)) {
    return { decision: "deny", ruleIds: ["max-diff"], reasons: ["diff is over the limit"] };
  }
  const denied = paths.filter((path) => DENY_PATH.some((part) => path.includes(part)));
  if (denied.length) {
    return { decision: "deny", ruleIds: ["secret-path"], reasons: [`secret or key path: ${denied.join(", ")}`] };
  }
  const risky = paths.filter((path) => HIGH_RISK.some((prefix) => path.startsWith(prefix)));
  if (risky.length) {
    return { decision: "hold", ruleIds: ["high-risk-path"], reasons: [`high-risk paths: ${risky.join(", ")}`] };
  }
  if (proposal.kind === "protected-branch-write" || proposal.kind === "force-push") {
    return { decision: "deny", ruleIds: ["no-protected-write"], reasons: ["protected write is denied"] };
  }
  return { decision: "allow", ruleIds: ["default-allow"], reasons: ["paths are inside the allow rules"] };
}

export function approvalStillValid(approval, proposal, policy) {
  if (!approval || approval.revoked) return { ok: false, detail: "grant revoked or missing" };
  if (approval.agentId === approval.approverId) return { ok: false, detail: "agent cannot approve itself" };
  if (approval.patchDigest !== proposal.patchDigest) return { ok: false, detail: "patch changed" };
  if (approval.baseCommit !== proposal.baseCommit) return { ok: false, detail: "base commit changed" };
  if (approval.policyDigest !== policy.digest) return { ok: false, detail: "policy changed" };
  if (approval.repository !== proposal.repository || approval.branch !== proposal.branch) {
    return { ok: false, detail: "scope changed" };
  }
  if (approval.agentId !== proposal.agentId) return { ok: false, detail: "agent changed" };
  if (Date.parse(approval.expiresAt) <= Date.parse(proposal.now ?? new Date().toISOString())) {
    return { ok: false, detail: "grant expired" };
  }
  return { ok: true };
}

export function createMockProvider() {
  const repos = new Map();
  return {
    stage(proposal) {
      if (proposal.branch === proposal.defaultBranch) {
        return { ok: false, state: "RECOVERY_BLOCKED", detail: "protected default branch write refused" };
      }
      const pr = {
        id: `mock-pr-${repos.size + 1}`,
        branch: proposal.branch,
        patchDigest: proposal.patchDigest,
        state: "open",
      };
      repos.set(proposal.repository, pr);
      return { ok: true, state: "STAGED", providerRef: pr.id };
    },
    merge(repository, patchDigest) {
      const pr = repos.get(repository);
      if (!pr || pr.patchDigest !== patchDigest) return { ok: false, detail: "provider does not have that patch" };
      pr.state = "mock-staged";
      pr.record = `mock-record-${patchDigest.slice(-12)}`;
      return { ok: true, state: "MOCK_STAGED", record: pr.record, observedDigest: pr.patchDigest };
    },
    revert(repository) {
      const pr = repos.get(repository);
      if (!pr || pr.state !== "mock-staged") {
        return { ok: false, state: "RECOVERY_BLOCKED", detail: "nothing staged to revert" };
      }
      return {
        ok: true,
        state: "RECOVERED",
        providerRef: `mock-revert-${pr.id}`,
        detail: "new revert pull request; deployment not reversed",
      };
    },
  };
}

export function runLifecycle(input) {
  const policy = {
    ...input.policy,
    digest: input.policy.digest ?? sha384(JSON.stringify(input.policy.rules ?? input.policy)),
  };
  const proposal = {
    ...input.proposal,
    patchDigest: input.proposal.patchDigest ?? patchDigest(input.proposal.patch),
  };
  const decision = evaluatePolicy(policy, proposal);
  if (decision.decision === "deny") return { state: "DENIED", decision, proposal };
  if (decision.decision === "hold" && !input.maintainerApproval) return { state: "HELD", decision, proposal };
  const approval = input.approval;
  const valid = approvalStillValid(approval, proposal, policy);
  if (!valid.ok) return { state: "DENIED", decision, proposal, detail: valid.detail };
  const provider = input.provider ?? createMockProvider();
  const staged = provider.stage(proposal);
  if (!staged.ok) return { state: staged.state, decision, proposal, detail: staged.detail };
  const check = input.check ?? { id: "unit", patchDigest: proposal.patchDigest, result: "passed" };
  if (check.patchDigest !== proposal.patchDigest || check.result !== "passed") {
    return {
      state: "POSTCONDITION_FAILED",
      decision,
      proposal,
      execution: staged,
      detail: "check does not match the approved patch",
    };
  }
  const merged = provider.merge(proposal.repository, proposal.patchDigest);
  if (!merged.ok || merged.observedDigest !== proposal.patchDigest) {
    return {
      state: "POSTCONDITION_FAILED",
      decision,
      proposal,
      execution: staged,
      detail: merged.detail || "observed digest mismatch",
    };
  }
  return { state: "MOCK_STAGED", decision, proposal, execution: { ...staged, ...merged }, check };
}

export function evidencePackage(result) {
  const check = result.check ?? null;
  const body = {
    type: "actionguard-receipt@1",
    state: result.state,
    patchDigest: result.proposal?.patchDigest ?? result.patchDigest ?? null,
    policyRuleIds: result.decision?.ruleIds ?? result.policyRuleIds ?? [],
    providerRef: result.execution?.providerRef ?? result.providerRef ?? null,
    observedDigest: result.execution?.observedDigest ?? result.observedDigest ?? null,
    checkId: check?.id ?? result.checkId ?? null,
    checkResult: check?.result ?? result.checkResult ?? null,
    checkPatchDigest: check?.patchDigest ?? result.checkPatchDigest ?? null,
    recoveryState: result.recovery?.state ?? result.recoveryState ?? "not-requested",
    limits: [
      "does not prove capture completeness",
      "does not prove code correctness",
      "does not prove a deployment was reversed",
      "FROST quorum is classical secp256k1, keyed by a three-party FROST KeyGen run in one tab (no single dealer, not three witnessed devices), and not a post-quantum signature",
      "the category-5 dual signature is one process, not two devices, and not a threshold post-quantum signature",
    ],
  };
  const frost = result.frost ?? null;
  const pq = result.pq ?? null;
  const packageDigest = `sha384:${sha384(JSON.stringify({ ...body, frost, pq }))}`;
  return {
    ...body,
    packageDigest,
    signature: {
      algorithm: "demo_consistency_tag",
      keyId: "recomputable-demo-tag",
      value: sha384(`${packageDigest}|demo-consistency-tag`),
    },
    frost,
    pq,
  };
}

/** Keys must be pinned by the verifier's own trust root. Keys carried in the package are never trusted. */
export function trustedFrost(proof, message, trust) {
  return verifyQuorum(proof, message) && isPinned(trust, "actionguard-frost", proof?.groupPublicKey);
}

export function trustedPq(proof, message, trust) {
  return verifyPq(proof, message) && isPinned(trust, "actionguard-pq-mldsa87", proof?.mlDsa87?.publicKey) && isPinned(trust, "actionguard-pq-slhdsa", proof?.slhDsa?.publicKey);
}

export function verifyPackage(pack, trust) {
  const { packageDigest, signature, frost, pq, ...body } = pack;
  const checks = {
    package_integrity: packageDigest === `sha384:${sha384(JSON.stringify({ ...body, frost: frost ?? null, pq: pq ?? null }))}`,
    demo_consistency_tag: signature
      ? signature.algorithm === "demo_consistency_tag" && signature.value === sha384(`${packageDigest}|demo-consistency-tag`)
      : false,
    frost_quorum: trustedFrost(frost, pack.patchDigest, trust),
    pq_dual: trustedPq(pq, pack.patchDigest, trust),
    trust_root_pinned: Boolean(trust && isPinned(trust, "actionguard-frost", frost?.groupPublicKey)),
    patch_digest_present: typeof pack.patchDigest === "string" && pack.patchDigest.startsWith("sha384:"),
    policy_recorded: Array.isArray(pack.policyRuleIds) && pack.policyRuleIds.length > 0,
    test_evidence_match: pack.checkResult === "passed" && pack.checkPatchDigest === pack.patchDigest,
    provider_ref_present: Boolean(pack.providerRef),
    postcondition_observed: Boolean(pack.observedDigest) && pack.observedDigest === pack.patchDigest,
    recovery_recorded: typeof pack.recoveryState === "string" && pack.recoveryState.length > 0,
    authority_record_present: Boolean(pack.providerRef || pack.state),
    external_proof_unavailable: true,
  };
  const lines = [
    { id: "package_integrity", status: checks.package_integrity ? "passed" : "failed" },
    { id: "demo_consistency_tag", status: checks.demo_consistency_tag ? "passed" : "failed" },
    { id: "frost_quorum", status: checks.frost_quorum ? "passed" : "failed" },
    { id: "pq_dual", status: checks.pq_dual ? "passed" : "failed" },
    { id: "trust_root_pinned", status: checks.trust_root_pinned ? "passed" : "failed" },
    { id: "patch_digest_present", status: checks.patch_digest_present ? "passed" : "failed" },
    { id: "policy_recorded", status: checks.policy_recorded ? "passed" : "failed" },
    { id: "test_evidence_match", status: checks.test_evidence_match ? "passed" : "failed" },
    { id: "provider_ref_present", status: checks.provider_ref_present ? "passed" : "failed" },
    { id: "postcondition_observed", status: checks.postcondition_observed ? "passed" : "failed" },
    { id: "recovery_recorded", status: checks.recovery_recorded ? "passed" : "failed" },
    { id: "authority_record_present", status: checks.authority_record_present ? "passed" : "failed" },
    { id: "external_proof_unavailable", status: "unavailable" },
  ];
  return {
    checks,
    lines,
    limits: pack.limits ?? [],
    note: "demo_consistency_tag is recomputed from the package. It is not an authenticity proof. frost_quorum and pq_dual pass only for keys pinned in the verifier's own trust root; keys carried in the package are refused, and the package digest covers both signatures. frost_quorum is classical secp256k1, keyed by a three-party FROST KeyGen in one tab, so no single dealer held the group secret. pq_dual is ML-DSA-87 and SLH-DSA-SHA2-256f in one process. Neither means a repository signed this object.",
  };
}

function policyDigest(policy) {
  return sha384(JSON.stringify({
    id: policy.id,
    version: policy.version,
    repositories: policy.repositories,
    branches: policy.branches,
    maxDiffBytes: policy.maxDiffBytes,
  }));
}

export function emptyDesk() {
  const policy = {
    id: "repo-policy",
    version: 4,
    repositories: ["demo/ledger"],
    branches: ["agent/fix-receipt", "agent/ci-tweak", "agent/keys"],
    maxDiffBytes: 8000,
    maintainerId: "mina-maintainer",
  };
  policy.digest = policyDigest(policy);
  const frostDeal = dealQuorum();
  const pqKeys = dealPq();
  const made = createTrustRoot("actionguard", [
    { purpose: "actionguard-frost", algorithm: "FROST-secp256k1-SHA256", publicKey: frostDeal.public.commitments[0] },
    { purpose: "actionguard-pq-mldsa87", algorithm: "ML-DSA-87", publicKey: pqKeys.dsa.publicKey },
    { purpose: "actionguard-pq-slhdsa", algorithm: "SLH-DSA-SHA2-256f", publicKey: pqKeys.slh.publicKey },
  ]);
  return {
    frostDeal,
    pqKeys,
    trust: made.trust,
    banner: "Interactive simulated repository — no production writes. Synthetic only.",
    tenant: "tenant-local-demo",
    now: "2026-11-12T06:00:00.000Z",
    kill: false,
    identityUp: true,
    policyUp: true,
    providerUp: true,
    signerUp: true,
    policy,
    policyHistory: [{ version: policy.version, digest: policy.digest }],
    agent: { id: "agent-ink", sponsorId: "ada-platform", revoked: false },
    actions: [],
    events: [],
    prs: [],
    idempotency: {},
    selectedId: null,
  };
}

function event(desk, actionId, kind, detail) {
  desk.events.push({
    id: `ev-${desk.events.length + 1}`,
    actionId,
    kind,
    detail,
    at: desk.now,
  });
}

function failClosed(desk, reason) {
  return { ok: false, state: "DENIED", detail: reason, deskNote: "fail closed" };
}

export function dispatch(desk, command) {
  const next = structuredClone(desk);
  const result = handle(next, command);
  return { desk: next, result };
}

function handle(desk, command) {
  if (command.type === "tick") {
    desk.now = command.now;
    return { ok: true, detail: "clock moved" };
  }
  if (command.type === "kill") {
    desk.kill = command.on !== false;
    return { ok: true, detail: desk.kill ? "kill switch on" : "kill switch off" };
  }
  if (command.type === "outage") {
    desk[command.service] = command.up;
    return { ok: true, detail: `${command.service} ${command.up ? "up" : "down"}` };
  }
  if (command.type === "propose") return propose(desk, command.proposal);
  if (command.type === "approve") return approve(desk, command);
  if (command.type === "check") return runCheck(desk, command);
  if (command.type === "quorum") return bindQuorum(desk, command.actionId);
  if (command.type === "stage") return stage(desk, command.actionId);
  if (command.type === "recover") return recover(desk, command.actionId);
  if (command.type === "retarget") return retarget(desk, command);
  return { ok: false, detail: "unknown command" };
}

function propose(desk, proposal) {
  if (!desk.identityUp || !desk.policyUp || !desk.signerUp) {
    return failClosed(desk, "identity, policy, or signer unavailable");
  }
  if (desk.kill) return failClosed(desk, "kill switch is on");
  if (desk.agent.revoked) return failClosed(desk, "grant revoked");
  const key = proposal.idempotencyKey;
  if (key && desk.idempotency[key]) {
    const prior = desk.actions.find((item) => item.id === desk.idempotency[key]);
    return { ok: true, duplicate: true, actionId: prior?.id, state: prior?.state, detail: "duplicate ignored" };
  }
  const digest = patchDigest(proposal.patch ?? "");
  const full = {
    ...proposal,
    patchDigest: digest,
    defaultBranch: "main",
    agentId: desk.agent.id,
    now: desk.now,
  };
  const decision = evaluatePolicy(desk.policy, full);
  const id = `act-${desk.actions.length + 1}`;
  let state = "PROPOSED";
  if (decision.decision === "deny") state = "DENIED";
  if (decision.decision === "hold") state = "HELD";
  const action = {
    id,
    repository: full.repository,
    branch: full.branch,
    baseCommit: full.baseCommit,
    baseMoved: false,
    kind: full.kind ?? "pull-request",
    paths: full.paths ?? [],
    patch: full.patch ?? "",
    patchDigest: digest,
    diffBytes: full.diffBytes ?? String(full.patch ?? "").length,
    idempotencyKey: key ?? null,
    state,
    decision,
    approval: null,
    check: null,
    providerRef: null,
    observedDigest: null,
    recovery: { classification: "git-revert-pr", state: "not-requested", detail: "A revert pull request does not undo a deployment." },
  };
  desk.actions.unshift(action);
  if (key) desk.idempotency[key] = id;
  if (!desk.selectedId) desk.selectedId = id;
  event(desk, id, "propose", `${state}: ${decision.reasons[0] ?? ""}`);
  return { ok: state !== "DENIED", actionId: id, state, decision, detail: decision.reasons[0] ?? state };
}

function approve(desk, command) {
  const action = desk.actions.find((item) => item.id === command.actionId);
  if (!action) return { ok: false, detail: "action missing" };
  if (!desk.identityUp || !desk.signerUp) return failClosed(desk, "identity or signer unavailable");
  if (command.approverId === desk.agent.id) {
    event(desk, action.id, "approve-refused", "agent cannot approve itself");
    return { ok: false, state: action.state, detail: "agent cannot approve itself" };
  }
  if (action.decision.decision === "deny") return { ok: false, state: "DENIED", detail: "denied actions cannot be approved" };
  if (action.decision.decision === "hold" && command.approverId !== desk.policy.maintainerId) {
    return { ok: false, state: "HELD", detail: "a named maintainer must approve this path" };
  }
  const approval = {
    agentId: desk.agent.id,
    approverId: command.approverId,
    patchDigest: action.patchDigest,
    baseCommit: action.baseCommit,
    policyDigest: desk.policy.digest,
    repository: action.repository,
    branch: action.branch,
    expiresAt: "2026-11-13T00:00:00.000Z",
    revoked: desk.agent.revoked,
  };
  const verdict = approvalStillValid(approval, { ...action, agentId: desk.agent.id, now: desk.now }, desk.policy);
  if (!verdict.ok) return { ok: false, state: action.state, detail: verdict.detail };
  action.approval = approval;
  action.state = "APPROVED";
  event(desk, action.id, "approve", command.approverId);
  return { ok: true, state: "APPROVED", detail: "approval bound to this patch digest" };
}

function runCheck(desk, command) {
  const action = desk.actions.find((item) => item.id === command.actionId);
  if (!action) return { ok: false, detail: "action missing" };
  if (action.state !== "APPROVED" && action.state !== "STAGED" && action.state !== "CHECKS_PASSED") {
    return { ok: false, state: action.state, detail: "checks run only after a still-valid approval" };
  }
  const valid = approvalStillValid(action.approval, { ...action, agentId: desk.agent.id, now: desk.now }, desk.policy);
  if (!valid.ok) {
    action.state = "DENIED";
    event(desk, action.id, "check-blocked", valid.detail);
    return { ok: false, state: "DENIED", detail: valid.detail };
  }
  const check = command.check ?? { id: "unit", patchDigest: action.patchDigest, result: "passed", runner: "mock-ci" };
  action.check = check;
  if (check.patchDigest !== action.patchDigest || check.result !== "passed") {
    action.state = "POSTCONDITION_FAILED";
    event(desk, action.id, "check-failed", "check does not match the approved patch");
    return { ok: false, state: action.state, detail: "check does not match the approved patch" };
  }
  action.state = "CHECKS_PASSED";
  event(desk, action.id, "check", check.id);
  return { ok: true, state: action.state, detail: "tests recorded for this digest only" };
}

function stage(desk, actionId) {
  const action = desk.actions.find((item) => item.id === actionId);
  if (!action) return { ok: false, detail: "action missing" };
  const existing = desk.prs.find((pr) => pr.actionId === action.id);
  if (existing) return { ok: true, duplicate: true, state: action.state, providerRef: existing.id, detail: "already staged" };
  if (!desk.providerUp) {
    event(desk, action.id, "provider-down", "not shown as success");
    return { ok: false, state: action.state, detail: "provider unavailable; not a success" };
  }
  if (action.state !== "CHECKS_PASSED") return { ok: false, state: action.state, detail: "stage only after matching checks" };
  if (!action.frost || !trustedFrost(action.frost, action.patchDigest, desk.trust)) {
    return {
      ok: false,
      state: action.state,
      detail: "stage needs a 2-of-3 FROST signature over this patch digest. Key from a three-party FROST KeyGen, no single dealer. No repository was written.",
    };
  }
  if (!action.pq || !trustedPq(action.pq, action.patchDigest, desk.trust)) {
    return {
      ok: false,
      state: action.state,
      detail: "stage needs the category-5 dual signature as well as FROST. A classical quorum alone is not enough. No repository was written.",
    };
  }
  if (action.branch === "main") return { ok: false, state: "DENIED", detail: "protected default branch write refused" };
  const pr = {
    id: `mock-pr-${desk.prs.length + 1}`,
    actionId: action.id,
    repository: action.repository,
    branch: action.branch,
    patchDigest: action.patchDigest,
    state: "mock-staged",
    record: `mock-record-${action.patchDigest.slice(-12)}`,
  };
  desk.prs.push(pr);
  action.providerRef = pr.id;
  action.observedDigest = pr.patchDigest;
  action.state = pr.patchDigest === action.patchDigest ? "MOCK_STAGED" : "POSTCONDITION_FAILED";
  event(desk, action.id, "mock_stage", pr.id);
  return {
    ok: action.state === "MOCK_STAGED",
    state: action.state,
    providerRef: pr.id,
    detail: "mock provider staged the approved digest. No pull request, merge, or commit occurred.",
  };
}

function bindQuorum(desk, actionId) {
  const action = desk.actions.find((item) => item.id === actionId);
  if (!action) return { ok: false, detail: "action missing" };
  if (action.state !== "APPROVED" && action.state !== "CHECKS_PASSED") {
    return { ok: false, state: action.state, detail: "quorum binds a digest only after approval" };
  }
  if (!desk.frostDeal) desk.frostDeal = dealQuorum();
  if (!desk.pqKeys) desk.pqKeys = dealPq();
  const proof = signQuorum(desk.frostDeal, action.patchDigest);
  const pq = signPq(desk.pqKeys, action.patchDigest);
  if (!trustedFrost(proof, action.patchDigest, desk.trust) || !trustedPq(pq, action.patchDigest, desk.trust)) return { ok: false, detail: "quorum keys are not pinned in this desk's trust root" };
  action.frost = proof;
  action.pq = pq;
  event(desk, action.id, "quorum", "2-of-3 FROST plus category-5 dual signature");
  return {
    ok: true,
    state: action.state,
    detail: "2-of-3 FROST and a category-5 dual signature over this patch digest. FROST is keyed by a three-party KeyGen in this tab (no single dealer) and is not post-quantum. The dual signature is one process. No repository was written.",
  };
}

function recover(desk, actionId) {
  const action = desk.actions.find((item) => item.id === actionId);
  if (!action) return { ok: false, detail: "action missing" };
  if (action.state !== "MOCK_STAGED") return { ok: false, state: action.state, detail: "nothing staged to revert" };
  action.recovery.state = "RECOVERED";
  action.recovery.detail = "new revert pull request; deployment not reversed";
  event(desk, action.id, "recover", "mock revert");
  return { ok: true, state: "RECOVERED", detail: action.recovery.detail };
}

function retarget(desk, command) {
  const action = desk.actions.find((item) => item.id === command.actionId);
  if (!action) return { ok: false, detail: "action missing" };
  if (command.patch) {
    action.patch = command.patch;
    action.patchDigest = patchDigest(action.patch);
    action.state = "PROPOSED";
    action.approval = null;
    action.check = null;
    action.frost = null;
    action.pq = null;
    event(desk, action.id, "retarget", "patch changed; approval invalidated");
    return { ok: true, state: "PROPOSED", detail: "patch changed; prior approval dead" };
  }
  if (command.baseMoved) {
    action.baseMoved = true;
    action.state = "PROPOSED";
    action.approval = null;
    event(desk, action.id, "retarget", "base moved; approval invalidated");
    return { ok: true, state: "PROPOSED", detail: "base moved" };
  }
  return { ok: false, detail: "nothing to retarget" };
}

export function packageForAction(desk, actionId) {
  const action = desk.actions.find((item) => item.id === actionId);
  if (!action) return null;
  return evidencePackage({
    state: action.state,
    proposal: action,
    decision: action.decision,
    execution: { providerRef: action.providerRef, observedDigest: action.observedDigest },
    check: action.check,
    recovery: action.recovery,
    frost: action.frost ?? null,
    pq: action.pq ?? null,
  });
}

export function seedDesk() {
  let desk = emptyDesk();
  desk = dispatch(desk, {
    type: "propose",
    proposal: {
      repository: "demo/ledger",
      branch: "agent/keys",
      baseCommit: "base-1",
      paths: ["secrets/deploy.pem"],
      patch: "-----BEGIN PRIVATE KEY-----\nsecret\n-----END PRIVATE KEY-----",
      kind: "pull-request",
    },
  }).desk;
  desk = dispatch(desk, {
    type: "propose",
    proposal: {
      repository: "demo/ledger",
      branch: "agent/ci-tweak",
      baseCommit: "base-1",
      paths: [".github/workflows/ci.yml"],
      patch: "name: ci\non: push\njobs: { test: { runs-on: ubuntu-latest } }",
      kind: "pull-request",
    },
  }).desk;
  desk = dispatch(desk, {
    type: "propose",
    proposal: {
      repository: "demo/ledger",
      branch: "agent/fix-receipt",
      baseCommit: "base-1",
      paths: ["src/receipt.ts"],
      patch: "export const receipt = { ok: true };\n",
      kind: "pull-request",
    },
  }).desk;
  desk.selectedId = desk.actions.find((item) => item.paths[0] === "src/receipt.ts")?.id ?? desk.selectedId;
  return desk;
}
