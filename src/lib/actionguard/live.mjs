/**
 * Action Guard policy and evidence for a real repository snapshot.
 * No network. MOCK_STAGED is never produced here.
 * Secret paths are classified before their patch text is hashed or returned.
 */
import { sha384 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { canonical } from "../continuity/envelope.mjs";

export const POLICY_ID = "private-policy";
export const POLICY_VERSION = "private-policy-v1";
export const PATCH_TYPE = "qv-action-guard-patch@1";
export const EVIDENCE_TYPE = "qv-action-guard-evidence@1";
export const CHECK_NAME = "Q-VITRN Action Guard";

const SECRET_EXT = [".pem", ".key", ".p12", ".pfx"];

/** @param {string} path */
export function classifyPath(path) {
  const norm = String(path ?? "").replaceAll("\\", "/").replace(/^\.\/+/, "");
  const base = norm.split("/").pop() ?? norm;
  const lower = base.toLowerCase();
  const folded = norm.toLowerCase();
  if (folded === "secrets" || folded.startsWith("secrets/") || folded.includes("/secrets/")) return "secret";
  if (SECRET_EXT.some((ext) => lower.endsWith(ext))) return "secret";
  if (lower === ".env" || lower.startsWith(".env.")) return "secret";
  if (lower.startsWith("credentials.")) return "secret";
  if (lower.startsWith("service-account") && lower.endsWith(".json")) return "secret";
  if (
    folded.startsWith(".github/workflows/") ||
    folded.startsWith(".github/actions/") ||
    folded.startsWith(".circleci/") ||
    folded.startsWith("infra/") ||
    folded.startsWith("terraform/") ||
    folded.startsWith("helm/") ||
    lower === ".gitlab-ci.yml" ||
    base === "Jenkinsfile" ||
    base === "Dockerfile"
  ) {
    return "workflow";
  }
  return "ordinary";
}

/** Drop patch text for secret paths before it can be hashed or sent back. */
export function redactFiles(files) {
  return (files ?? []).map((file) => {
    const path = String(file.path ?? file.filename ?? "");
    const kind = classifyPath(path);
    const secret = kind === "secret";
    return {
      path,
      status: String(file.status ?? "modified"),
      blobSha: String(file.blobSha ?? file.sha ?? ""),
      previousPath: file.previousPath || file.previous_filename || "",
      kind,
      contentOmitted: secret || Boolean(file.contentOmitted),
      patch: secret ? "" : String(file.patch ?? ""),
    };
  });
}

/** @param {any} input */
export function canonicalPatch(input) {
  const files = redactFiles(input.files)
    .map((file) => ({
      path: file.path,
      status: file.status,
      blobSha: file.blobSha,
      previousPath: file.previousPath,
      contentOmitted: file.contentOmitted,
      patch: file.contentOmitted ? "" : file.patch,
    }))
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return {
    t: PATCH_TYPE,
    provider: String(input.provider ?? ""),
    owner: String(input.owner ?? ""),
    repository: String(input.repository ?? ""),
    pullRequestNumber: input.pullRequestNumber == null ? null : Number(input.pullRequestNumber),
    baseRef: String(input.baseRef ?? ""),
    baseCommitSha: String(input.baseCommitSha ?? ""),
    headRef: String(input.headRef ?? ""),
    headCommitSha: String(input.headCommitSha ?? ""),
    files,
  };
}

/** @param {any} value */
export function patchDigestOf(value) {
  return `sha384:${bytesToHex(sha384(new TextEncoder().encode(canonical(value))))}`;
}

/** Digest the complete evidence object before any chain anchoring. */
export function evidenceDigestOf(value) {
  return `sha384:${bytesToHex(sha384(new TextEncoder().encode(canonical(value))))}`;
}

/** @param {ReturnType<typeof redactFiles>} files */
export function decidePolicy(files) {
  const rows = redactFiles(files);
  const secrets = rows.filter((file) => file.kind === "secret");
  if (secrets.length) {
    return {
      decision: "DENIED",
      reasonCodes: ["SECRET_PATH_PROHIBITED"],
      explanation: `Prohibited secret path: ${secrets.map((file) => file.path).join(", ")}. The patch text was not collected.`,
    };
  }
  const workflows = rows.filter((file) => file.kind === "workflow");
  if (workflows.length) {
    return {
      decision: "HELD",
      reasonCodes: ["WORKFLOW_REQUIRES_MAINTAINER"],
      explanation: `${workflows.map((file) => file.path).join(", ")} requires named maintainer approval. This result does not grant it.`,
    };
  }
  if (!rows.length) {
    return {
      decision: "FAILED",
      reasonCodes: ["PROVIDER_UNAVAILABLE"],
      explanation: "No changed files were returned for this base and head. Nothing was approved.",
    };
  }
  return {
    decision: "PROPOSED",
    reasonCodes: ["POLICY_ALLOW"],
    explanation:
      "Ordinary paths. Policy does not deny them. This is not PASSED: no FROST quorum and no category-5 signatures are attached to this result.",
  };
}

const LIMITS = [
  "Path policy for this exact base SHA and head SHA. A new commit makes it stale.",
  "Category-5 signatures and FROST are not attached. PASSED is not claimed without them.",
  "A signature would not prove the code is safe, who wrote it, or that GitHub merged it.",
  "Secret file contents are not stored. A prohibited path is denied from its name.",
  "No automatic merge and no automatic deployment.",
];

/** @param {any} input */
export function buildEvidence(input) {
  const files = redactFiles(input.files);
  const body = canonicalPatch({ ...input, files });
  const verdict = decidePolicy(files);
  if (verdict.decision === "MOCK_STAGED") throw new Error("live evaluation cannot be MOCK_STAGED");
  return {
    type: EVIDENCE_TYPE,
    provider: body.provider,
    owner: body.owner,
    repository: body.repository,
    visibility: input.visibility === "private" ? "private" : "public",
    pullRequestNumber: body.pullRequestNumber,
    baseRef: body.baseRef,
    baseCommitSha: body.baseCommitSha,
    headRef: body.headRef,
    headCommitSha: body.headCommitSha,
    patchDigestAlgorithm: "sha384",
    patchDigestCanonical: PATCH_TYPE,
    patchDigest: patchDigestOf(body),
    policyId: POLICY_ID,
    policyVersion: POLICY_VERSION,
    decision: verdict.decision,
    reasonCodes: verdict.reasonCodes,
    explanation: verdict.explanation,
    files: files.map((file) => ({
      path: file.path,
      status: file.status,
      kind: file.kind,
      blobSha: file.blobSha,
      contentOmitted: file.contentOmitted,
    })),
    trustRootFingerprint: null,
    frostStatus: "not-attached",
    mlDsa87Status: "not-attached",
    slhDsaStatus: "not-attached",
    approvers: [],
    approverIds: [],
    postcondition: null,
    externalWrites: "disabled",
    automaticMerge: false,
    automaticDeployment: false,
    createdAt: input.createdAt ?? new Date().toISOString(),
    expiresAt: input.expiresAt ?? null,
    limits: LIMITS,
  };
}

/** Reasons the previous evidence no longer covers `next`. Empty means it still matches. */
export function staleReasons(previous, next) {
  if (!previous || !next) return [];
  /** @type {string[]} */
  const reasons = [];
  if (previous.headCommitSha !== next.headCommitSha) reasons.push("HEAD_COMMIT_CHANGED");
  if (previous.baseCommitSha !== next.baseCommitSha) reasons.push("BASE_COMMIT_CHANGED");
  if (previous.patchDigest !== next.patchDigest) reasons.push("PATCH_DIGEST_MISMATCH");
  if (previous.policyVersion !== next.policyVersion) reasons.push("POLICY_VERSION_CHANGED");
  if (
    previous.trustRootFingerprint &&
    next.trustRootFingerprint &&
    previous.trustRootFingerprint !== next.trustRootFingerprint
  ) {
    reasons.push("TRUST_ROOT_FAILURE");
  }
  const priorApprovers = (previous.approverIds ?? []).join(",");
  const nextApprovers = (next.approverIds ?? []).join(",");
  if (priorApprovers !== nextApprovers && (priorApprovers || nextApprovers)) reasons.push("UNAUTHORIZED_APPROVER");
  if (previous.expiresAt && Date.parse(previous.expiresAt) <= Date.parse(next.createdAt ?? new Date().toISOString())) {
    reasons.push("EVIDENCE_EXPIRED");
  }
  return reasons;
}

/**
 * Attach a verifier result. The server does not call this with client-supplied proofs:
 * a key the object itself carries is not a trust root.
 * @param {any} evidence @param {any} attachment
 */
export function applyEvidence(evidence, attachment) {
  if (!attachment || evidence.decision === "DENIED") return evidence;
  const next = { ...evidence, reasonCodes: [...evidence.reasonCodes], limits: evidence.limits };
  if (attachment.trustOk === false) {
    return {
      ...next,
      decision: "FAILED",
      reasonCodes: ["TRUST_ROOT_FAILURE"],
      explanation: "The signing key is not pinned in the trust root held by the verifier. A key carried in the file is not enough.",
      trustRootFingerprint: attachment.trustRootFingerprint ?? null,
    };
  }
  if (attachment.pqOk === false) {
    return {
      ...next,
      decision: "FAILED",
      reasonCodes: ["PQ_SIGNATURE_FAILURE"],
      explanation: "ML-DSA-87 or SLH-DSA-SHA2-256f did not verify over this patch digest.",
    };
  }
  if (attachment.frostOk === false || Number(attachment.frostParticipants ?? 0) < 2) {
    return {
      ...next,
      decision: "FAILED",
      reasonCodes: ["FROST_QUORUM_INCOMPLETE"],
      explanation: "FROST needs 2 of 3 participants. One signature is not a quorum.",
    };
  }
  if (evidence.decision === "PROPOSED") {
    return {
      ...next,
      decision: "PASSED",
      explanation:
        "Policy allows these paths and the attached evidence verified against the verifier's trust root. This does not prove the code is safe, and it is not a merge.",
      frostStatus: "verified",
      mlDsa87Status: "verified",
      slhDsaStatus: "verified",
      trustRootFingerprint: attachment.trustRootFingerprint ?? null,
    };
  }
  return next;
}

/** @param {string} decision */
export function conclusionFor(decision) {
  if (decision === "PASSED") return "success";
  if (decision === "HELD") return "action_required";
  if (decision === "DENIED" || decision === "FAILED") return "failure";
  if (decision === "STALE") return "stale";
  return "neutral";
}

/** @param {any} evidence */
export function checkTitle(evidence) {
  if (evidence.decision === "HELD") {
    const path = evidence.files.find((file) => file.kind === "workflow")?.path;
    return path ? `HELD — ${path} requires named maintainer approval` : "HELD — a required approval is missing";
  }
  if (evidence.decision === "DENIED") return "DENIED — prohibited secret path detected";
  if (evidence.decision === "FAILED" && evidence.reasonCodes?.includes("PQ_SIGNATURE_FAILURE")) {
    return "FAILED — ML-DSA-87 verification failed";
  }
  if (evidence.decision === "FAILED" && evidence.reasonCodes?.includes("TRUST_ROOT_FAILURE")) {
    return "FAILED — trust root refused the signing key";
  }
  if (evidence.decision === "FAILED") return "FAILED — the evaluation could not be completed";
  if (evidence.decision === "PASSED") return "PASSED — exact patch verified and policy requirements satisfied";
  if (evidence.decision === "STALE") return "STALE — the evaluated patch is no longer current";
  return "PROPOSED — policy allows ordinary paths; category-5 evidence is not on this check";
}

/** @param {any} evidence */
export function checkRunPayload(evidence) {
  const summary = [
    `Decision: ${evidence.decision}`,
    `Repository: ${evidence.owner}/${evidence.repository} (${evidence.visibility})`,
    evidence.pullRequestNumber ? `Pull request: #${evidence.pullRequestNumber}` : "Pull request: none",
    `Base: ${evidence.baseCommitSha}`,
    `Head: ${evidence.headCommitSha}`,
    `Patch digest: ${evidence.patchDigest}`,
    `Policy: ${evidence.policyId}@${evidence.policyVersion}`,
    `Reasons: ${(evidence.reasonCodes ?? []).join(", ") || "none"}`,
    evidence.explanation,
    `ML-DSA-87: ${evidence.mlDsa87Status}. SLH-DSA-SHA2-256f: ${evidence.slhDsaStatus}. FROST: ${evidence.frostStatus}.`,
    "No merge and no deployment were performed. Secret contents were not collected.",
  ];
  return {
    name: CHECK_NAME,
    head_sha: evidence.headCommitSha,
    status: "completed",
    conclusion: conclusionFor(evidence.decision),
    output: { title: checkTitle(evidence), summary: summary.join("\n") },
  };
}
