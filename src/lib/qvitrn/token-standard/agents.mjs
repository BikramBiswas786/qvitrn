import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { canonicalBody } from "./keys.mjs";

/**
 * An AI agent gets a scoped delegation, not an owner key.
 * The agent cannot change its own policy. The emergency key can revoke it.
 */
export function openAgent({
  agentKeyId,
  ownerKeyId,
  assets,
  operations,
  amountLimit = "0",
  expiresAt,
  recipients = [],
  rateLimit = 1,
  humanApproval = "0",
  emergencyKeyId,
  receiptDestination,
}) {
  if (![agentKeyId, ownerKeyId, emergencyKeyId].every((id) => typeof id === "string" && id.startsWith("qvitrn:key:"))) {
    throw new Error("key");
  }
  if (agentKeyId === ownerKeyId || agentKeyId === emergencyKeyId) throw new Error("key");
  if (!Array.isArray(assets) || assets.length === 0) throw new Error("assets");
  if (!Array.isArray(operations) || operations.length === 0) throw new Error("operations");
  if (!Number.isSafeInteger(expiresAt) || !Number.isSafeInteger(rateLimit) || rateLimit < 1) throw new Error("limit");
  const policy = {
    standard: "qvitrn-agent-1",
    version: 1,
    agentKeyId,
    ownerKeyId,
    assets: [...assets].sort(),
    operations: [...operations].sort(),
    amountLimit,
    expiresAt,
    recipients: [...recipients].sort(),
    rateLimit,
    humanApproval,
    emergencyKeyId,
    receiptDestination,
    status: "active",
    used: 0,
  };
  return { ...policy, policyHash: hashPolicy(policy) };
}

export function agentMay(policy, intent, now) {
  if (policy.status !== "active") return "revoked";
  if (now > policy.expiresAt) return "expired";
  if (!policy.assets.includes(intent.asset_id)) return "asset";
  if (!policy.operations.includes(intent.intent)) return "operation";
  if (policy.recipients.length > 0 && intent.to_key_id && !policy.recipients.includes(intent.to_key_id)) return "recipient";
  if (intent.amount && BigInt(intent.amount) > BigInt(policy.amountLimit)) return "amount";
  if (policy.used >= policy.rateLimit) return "rate";
  if (policy.humanApproval !== "0" && BigInt(intent.amount || "0") > BigInt(policy.humanApproval)) return "approval";
  return "";
}

export function spendAgent(policy) {
  return { ...policy, used: policy.used + 1 };
}

export function revokeAgent(policy, byKeyId) {
  if (byKeyId !== policy.emergencyKeyId && byKeyId !== policy.ownerKeyId) return { ok: false, reason: "owner", policy };
  return { ok: true, reason: "", policy: { ...policy, status: "revoked", used: policy.used } };
}

/** An agent intent that tries to rewrite the policy is refused. The policy hash is fixed. */
export function agentCannotRewrite(policy, proposed) {
  return hashPolicy({ ...policy, ...proposed, policyHash: undefined, used: policy.used, status: policy.status }) !== policy.policyHash
    ? "policy"
    : "";
}

function hashPolicy(policy) {
  const { policyHash, used, ...rest } = policy;
  return bytesToHex(sha256(new TextEncoder().encode(canonicalBody(rest))));
}
