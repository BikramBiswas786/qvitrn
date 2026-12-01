import { verifyHybridObject, hybridPublicKeys } from "./hybrid-sign.mjs";

const DEFAULT_DELAY = 86_400;

export function emptyRecovery({ tokenId, ownerKeyId, guardians }) {
  if (!Array.isArray(guardians) || guardians.length !== 3) throw new Error("three guardians required");
  const ids = guardians.map((guardian) => guardian.pq.keyId);
  if (new Set(ids).size !== 3) throw new Error("guardians must be distinct");
  return {
    tokenId,
    ownerKeyId,
    guardianKeyIds: ids,
    status: "active",
    pending: null,
  };
}

function guardianById(guardians, keyId) {
  return guardians.find((guardian) => guardian.pq.keyId === keyId) || null;
}

function countApprovals(intent, approvals, guardians) {
  const used = new Set();
  for (const approval of approvals) {
    const guardian = guardianById(guardians, approval.keyId);
    if (!guardian) return { ok: false, reason: "guardian" };
    if (used.has(approval.keyId)) return { ok: false, reason: "duplicate_guardian" };
    const signed = { ...intent };
    const ok = verifyHybridObject(signed, approval.signatures, hybridPublicKeys(guardian));
    if (!ok) return { ok: false, reason: "guardian_signature" };
    used.add(approval.keyId);
  }
  if (used.size < 2) return { ok: false, reason: "quorum" };
  return { ok: true, reason: "" };
}

/**
 * Two of three guardians propose a new owner. The owner can cancel until the timelock ends.
 * Nobody, including an operator, can rotate the owner alone.
 */
export function proposeRecovery(record, intent, approvals, guardians, now, delay = DEFAULT_DELAY) {
  if (record.status !== "active" || record.pending) return { ok: false, reason: "transition", record };
  if (intent.intent !== "propose_recovery") return { ok: false, reason: "intent", record };
  if (intent.token_id !== record.tokenId) return { ok: false, reason: "token", record };
  if (!intent.new_owner_key_id || intent.new_owner_key_id === record.ownerKeyId) return { ok: false, reason: "recipient", record };
  const quorum = countApprovals(intent, approvals, guardians);
  if (!quorum.ok) return { ok: false, reason: quorum.reason, record };
  return {
    ok: true,
    reason: "",
    record: {
      ...record,
      status: "pending",
      pending: { newOwnerKeyId: intent.new_owner_key_id, executeAfter: now + delay, proposedAt: now },
    },
  };
}

export function cancelRecovery(record, intent, signatures, owner, now) {
  if (record.status !== "pending" || !record.pending) return { ok: false, reason: "transition", record };
  if (now >= record.pending.executeAfter) return { ok: false, reason: "timelock", record };
  if (intent.intent !== "cancel_recovery" || intent.from_key_id !== record.ownerKeyId) return { ok: false, reason: "owner", record };
  if (!verifyHybridObject(intent, signatures, hybridPublicKeys(owner))) return { ok: false, reason: "hybrid_signature", record };
  return { ok: true, reason: "", record: { ...record, status: "active", pending: null } };
}

export function completeRecovery(record, intent, approvals, guardians, now) {
  if (record.status !== "pending" || !record.pending) return { ok: false, reason: "transition", record };
  if (now < record.pending.executeAfter) return { ok: false, reason: "timelock", record };
  if (intent.intent !== "complete_recovery") return { ok: false, reason: "intent", record };
  if (intent.new_owner_key_id !== record.pending.newOwnerKeyId) return { ok: false, reason: "recipient", record };
  const quorum = countApprovals(intent, approvals, guardians);
  if (!quorum.ok) return { ok: false, reason: quorum.reason, record };
  return {
    ok: true,
    reason: "",
    record: { ...record, status: "active", ownerKeyId: record.pending.newOwnerKeyId, pending: null },
  };
}
