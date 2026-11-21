// @ts-nocheck
/**
 * Per-account Action Guard archive.
 * One record per commit. No patch text. No zero-knowledge proof.
 * The quantum-resistant half is a category-5 signature over the record subject.
 * The years-long ordered log is the Hedera topic; a database is the lookup index when configured.
 */
import { sha384 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { canonical } from "../continuity/envelope.mjs";
import { createCat5Signer, makeCat5, verifyCat5 } from "../models/models.mjs";
import { asChain } from "./seats/ids.mjs";

export const ARCHIVE_TYPE = "qv-action-guard-record@1";

/** @param {string | null | undefined} account @param {string} owner @param {string} repo */
export function deskIdForArchive(account, owner, repo, seat = "hedera") {
  const chain = asChain(seat) || "hedera";
  const login = String(account ?? "").trim();
  if (/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/.test(login)) return `${chain}:github:${login}`;
  return `${chain}:public:${owner}/${repo}`;
}

/**
 * @param {any} evidence
 * @param {string} deskId
 */
export function archiveSubject(evidence, deskId) {
  return {
    type: ARCHIVE_TYPE,
    deskId,
    repository: `${evidence.owner}/${evidence.repository}`,
    visibility: evidence.visibility === "private" ? "private" : "public",
    pullRequest: evidence.pullRequestNumber ?? null,
    baseCommit: evidence.baseCommitSha,
    headCommit: evidence.headCommitSha,
    patchDigest: evidence.patchDigest,
    evidenceDigest: evidence.chainAnchor?.evidenceDigest ?? evidence.patchDigest,
    decision: evidence.decision,
    reasons: evidence.reasonCodes ?? [],
    paths: (evidence.files ?? []).map((file) => file.path),
    policy: `${evidence.policyId}@${evidence.policyVersion}`,
    createdAt: evidence.createdAt,
  };
}

/**
 * @param {any} evidence
 * @param {string} deskId
 * @param {ReturnType<typeof createCat5Signer>} [signer]
 */
export function makeArchiveRecord(evidence, deskId, signer = createCat5Signer()) {
  const subject = archiveSubject(evidence, deskId);
  const cat5 = makeCat5(signer, subject);
  const checked = verifyCat5(cat5, signer.trust, subject);
  return {
    id: subject.evidenceDigest,
    deskId,
    subject,
    cat5,
    trust: signer.trust,
    quantum: {
      ok: checked.ok,
      assurance: checked.assurance,
      detail: checked.detail,
      category: 5,
      algorithms: ["ML-DSA-87 (FIPS 204)", "SLH-DSA-SHA2-256f (FIPS 205)"],
      zeroKnowledge: false,
      note: "Category-5 dual signature over the record subject. Patch text is never included. Not a zero-knowledge proof.",
    },
    chain: evidence.chainAnchor
      ? {
          topicId: evidence.chainAnchor.topicId,
          sequence: evidence.chainAnchor.sequence,
          transactionId: evidence.chainAnchor.transactionId,
          transactionUrl: evidence.chainAnchor.transactionUrl,
        }
      : null,
  };
}

/** SHA-384 Merkle root over sorted record ids. One root can cover a day's commits. */
export function batchRoot(ids) {
  const leaves = [...ids].map((id) => String(id)).sort();
  if (!leaves.length) return "";
  let layer = leaves.map((id) => bytesToHex(sha384(new TextEncoder().encode(`qv-archive-leaf@1|${id}`))));
  while (layer.length > 1) {
    const next = [];
    for (let i = 0; i < layer.length; i += 2) {
      const left = layer[i];
      const right = layer[i + 1] ?? left;
      next.push(bytesToHex(sha384(new TextEncoder().encode(`qv-archive-node@1|${canonical([left, right])}`))));
    }
    layer = next;
  }
  return `sha384:${layer[0]}`;
}

/**
 * @param {Map<string, any[]>} buckets
 * @param {any} record
 */
export function rememberArchive(buckets, record) {
  const list = buckets.get(record.deskId) ?? [];
  if (!list.some((item) => item.id === record.id && item.subject.headCommit === record.subject.headCommit)) {
    list.unshift(record);
  }
  buckets.set(record.deskId, list.slice(0, 400));
  return buckets.get(record.deskId);
}

/** @param {Map<string, any[]>} buckets @param {string} deskId */
export function readArchive(buckets, deskId) {
  return buckets.get(deskId) ?? [];
}
