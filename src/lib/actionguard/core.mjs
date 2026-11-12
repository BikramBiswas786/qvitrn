/**
 * Local synthetic ActionGuard core.
 * No network, no secrets, no live repository, no custom cryptography.
 * SHA-384 is from @noble/hashes. The local test signer is not a production signature.
 */
import { sha384 as sha384Bytes } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";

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
    ],
  };
  const packageDigest = `sha384:${sha384(JSON.stringify(body))}`;
  return {
    ...body,
    packageDigest,
    signature: {
      algorithm: "demo_consistency_tag",
      keyId: "recomputable-demo-tag",
      value: sha384(`${packageDigest}|demo-consistency-tag`),
    },
  };
}

export function verifyPackage(pack) {
  const { packageDigest, signature, ...body } = pack;
  const checks = {
    package_integrity: packageDigest === `sha384:${sha384(JSON.stringify(body))}`,
    demo_consistency_tag: signature
      ? signature.algorithm === "demo_consistency_tag" && signature.value === sha384(`${packageDigest}|demo-consistency-tag`)
      : false,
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
    note: "demo_consistency_tag is recomputed from the package. It is not an authenticity proof, a production signature, or evidence that a person or a repository signed this object.",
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
  return {
    banner: "LOCAL SYNTHETIC DEMO — NO LIVE REPOSITORY OR PRODUCTION ACCESS",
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

function recover(desk, actionId) {
  const action = desk.actions.find((item) => item.id === actionId);
  if (!action) return { ok: false, detail: "action missing" };
  action.recovery.state = "requested";
  if (action.state !== "MOCK_STAGED") {
    action.recovery.state = "blocked";
    action.state = "RECOVERY_BLOCKED";
    event(desk, action.id, "recover-blocked", "nothing staged");
    return { ok: false, state: "RECOVERY_BLOCKED", detail: "nothing staged to revert" };
  }
  if (action.baseMoved) {
    action.recovery.state = "blocked";
    action.state = "RECOVERY_BLOCKED";
    event(desk, action.id, "recover-blocked", "base moved; human required");
    return { ok: false, state: "RECOVERY_BLOCKED", detail: "base moved or the revert would conflict; a human is required" };
  }
  action.state = "RECOVERED";
  action.recovery = {
    classification: "git-revert-pr",
    state: "recovered",
    providerRef: `mock-revert-${action.providerRef}`,
    detail: "New revert pull request. This does not reverse a deployment, an API call, or a database change.",
  };
  event(desk, action.id, "recover", action.recovery.providerRef);
  return { ok: true, state: "RECOVERED", detail: action.recovery.detail };
}

function retarget(desk, command) {
  const action = desk.actions.find((item) => item.id === command.actionId);
  if (!action) return { ok: false, detail: "action missing" };
  if (command.patch != null) {
    action.patch = command.patch;
    action.patchDigest = patchDigest(command.patch);
  }
  if (command.baseCommit) action.baseCommit = command.baseCommit;
  if (command.baseMoved != null) action.baseMoved = command.baseMoved;
  if (action.approval) {
    const valid = approvalStillValid(action.approval, { ...action, agentId: desk.agent.id, now: desk.now }, desk.policy);
    if (!valid.ok) {
      action.state = "DENIED";
      event(desk, action.id, "invalidated", valid.detail);
      return { ok: false, state: "DENIED", detail: valid.detail };
    }
  }
  event(desk, action.id, "retarget", "proposal edited before approval");
  return { ok: true, state: action.state, patchDigest: action.patchDigest, detail: "digest recomputed" };
}

export function seedDesk() {
  let desk = emptyDesk();
  const seeds = [
    {
      idempotencyKey: "safe-1",
      repository: "demo/ledger",
      branch: "agent/fix-receipt",
      baseCommit: "base-100",
      paths: ["src/receipt.ts"],
      patch: "export const line = \"receipt\";\n",
      kind: "pull-request",
    },
    {
      idempotencyKey: "ci-1",
      repository: "demo/ledger",
      branch: "agent/ci-tweak",
      baseCommit: "base-100",
      paths: [".github/workflows/ci.yml"],
      patch: "name: ci\non: push\n",
      kind: "pull-request",
    },
    {
      idempotencyKey: "key-1",
      repository: "demo/ledger",
      branch: "agent/keys",
      baseCommit: "base-100",
      paths: ["secrets/deploy.pem"],
      patch: "not-a-real-key\n",
      kind: "pull-request",
    },
  ];
  for (const proposal of seeds) desk = dispatch(desk, { type: "propose", proposal }).desk;
  desk.selectedId = desk.actions.find((item) => item.state === "PROPOSED")?.id ?? desk.actions[0]?.id ?? null;
  return desk;
}

export function packageForAction(desk, actionId) {
  const action = desk.actions.find((item) => item.id === actionId);
  if (!action) return null;
  return evidencePackage({
    state: action.state,
    patchDigest: action.patchDigest,
    policyRuleIds: action.decision.ruleIds,
    providerRef: action.providerRef,
    observedDigest: action.observedDigest,
    check: action.check,
    recoveryState: action.recovery?.state ?? "not-requested",
  });
}
