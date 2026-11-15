/**
 * Per-desk lead inbox.
 * One browser, one desk name, one archive. Another name does not see these rows.
 * Patch text is never stored. A category-5 pair seals each approval.
 * Not a merge. Not a zero-knowledge proof.
 */
import { dealPq, signPq, verifyPq } from "./pq.mjs";

export const LEAD_PREFIX = "qv-lead-desk@1:";

const SEED = [
  {
    id: "pr-rules",
    kind: "pull-request",
    author: "agent",
    repository: "northwind/billing",
    ref: "#41",
    paths: ["AGENTS.md"],
    analysis: "The agent rewrote the project instructions in the same pull request. Policy is the base desk. A green CI check does not see this.",
    decision: "DENIED",
    canApprove: false,
    reason: "policy-not-in-pr",
  },
  {
    id: "pr-ci",
    kind: "pull-request",
    author: "agent",
    repository: "northwind/billing",
    ref: "#42",
    paths: [".github/workflows/ci.yml"],
    analysis: "The workflow asks for contents: write. Unit tests would still pass. Denied before a human is asked.",
    decision: "DENIED",
    canApprove: false,
    reason: "workflow-permission",
  },
  {
    id: "commit-secret",
    kind: "commit",
    author: "agent",
    repository: "northwind/billing",
    ref: "a1b2c3d",
    paths: ["secrets/deploy.pem"],
    analysis: "Secret path on a commit. The patch text is not collected. An agent cannot approve this, and neither can the lead.",
    decision: "DENIED",
    canApprove: false,
    reason: "secret-path",
  },
  {
    id: "pr-invoice",
    kind: "pull-request",
    author: "human",
    repository: "northwind/billing",
    ref: "#43",
    paths: ["src/invoice.ts"],
    analysis: "Ordinary source. Waiting on the named lead. Approval binds this digest only. It is not a merge.",
    decision: "HELD",
    canApprove: true,
    reason: "awaiting-lead",
  },
  {
    id: "pr-release",
    kind: "pull-request",
    author: "human",
    repository: "northwind/billing",
    ref: "#44",
    paths: [".github/workflows/release.yml"],
    analysis: "Release workflow. Held for the lead. A green test is not a review of a deploy path.",
    decision: "HELD",
    canApprove: true,
    reason: "high-risk-path",
  },
];

/** @param {string} raw */
export function normalizeDesk(raw) {
  const id = String(raw ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, "")
    .slice(0, 40);
  return id || "this-browser";
}

function keyFor(deskId) {
  return `${LEAD_PREFIX}${normalizeDesk(deskId)}`;
}

function seedBox(deskId) {
  const now = "2026-11-15T08:00:00.000Z";
  return {
    deskId: normalizeDesk(deskId),
    reviews: SEED.map((item) => ({ ...item, paths: [...item.paths], status: item.decision })),
    notices: SEED.filter((item) => item.decision === "HELD").map((item) => ({
      id: `notice-${item.id}`,
      at: now,
      decision: "HELD",
      path: item.paths[0],
      repository: item.repository,
      ref: item.ref,
      detail: `${item.kind} ${item.ref} is waiting on this desk only. It is not sent to another desk.`,
    })),
    archive: [],
  };
}

/** @param {Storage} storage @param {string} deskId */
export function openLead(storage, deskId) {
  const key = keyFor(deskId);
  try {
    const raw = storage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.deskId === normalizeDesk(deskId)) return parsed;
    }
  } catch {
    /* a bad row is replaced by a fresh desk */
  }
  const box = seedBox(deskId);
  storage.setItem(key, JSON.stringify(box));
  return box;
}

/** @param {Storage} storage @param {any} box */
export function saveLead(storage, box) {
  storage.setItem(keyFor(box.deskId), JSON.stringify(box));
  return box;
}

function subjectOf(box, review, decision) {
  return {
    type: "qv-lead-receipt@1",
    deskId: box.deskId,
    repository: review.repository,
    kind: review.kind,
    ref: review.ref,
    author: review.author,
    paths: review.paths,
    decision,
    reason: review.reason,
    bodyIgnored: true,
    patchStored: false,
  };
}

/**
 * Lead approval. An agent cannot approve. A denied path cannot be approved.
 * The receipt is sealed with ML-DSA-87 and SLH-DSA-SHA2-256f. Patch text is not in it.
 * @param {any} box
 * @param {string} reviewId
 * @param {string} leadName
 */
export function approveReview(box, reviewId, leadName) {
  const review = box.reviews.find((item) => item.id === reviewId);
  if (!review) return { ok: false, detail: "That review is not on this desk." };
  if (review.author === "agent") return { ok: false, detail: "An agent cannot approve its own change." };
  if (!review.canApprove || review.decision === "DENIED") return { ok: false, detail: "This path is refused. Approval is not offered." };
  if (review.status === "APPROVED") return { ok: false, detail: "Already approved on this desk. Not a merge." };
  const decision = "APPROVED";
  const subject = subjectOf(box, review, decision);
  const signer = dealPq();
  const message = JSON.stringify(subject);
  const seal = signPq(signer, message);
  const checked = verifyPq(seal, message) === true;
  if (!checked) return { ok: false, detail: "Category-5 seal did not verify. Nothing was stored." };
  review.status = decision;
  const record = {
    id: review.id,
    at: new Date().toISOString(),
    lead: String(leadName || "lead").slice(0, 40),
    subject,
    sealOk: checked,
    quantum: {
      category: 5,
      algorithms: ["ML-DSA-87", "SLH-DSA-SHA2-256f"],
      standard: "FIPS 204 and FIPS 205",
      zeroKnowledge: false,
    },
    mlDsa87: seal.mlDsa87.algorithm,
    slhDsa: seal.slhDsa.algorithm,
  };
  box.archive.unshift(record);
  box.notices.unshift({
    id: `approved-${review.id}`,
    at: record.at,
    decision,
    path: review.paths[0],
    repository: review.repository,
    ref: review.ref,
    detail: `You approved ${review.kind} ${review.ref}. The receipt is on this desk only. It is not a merge.`,
  });
  return { ok: true, detail: `Approved ${review.ref} on ${box.deskId}. Category-5 seal checks. Not a merge.`, record };
}

export function toMarkdown(box) {
  const lines = [
    `# Action Guard lead desk — ${box.deskId}`,
    "",
    "Private to this desk. Patch text is not in this file. Not a zero-knowledge proof. Not a merge.",
    "",
    "## Waiting",
    "",
    "| Ref | Kind | Author | Decision | Paths |",
    "| --- | --- | --- | --- | --- |",
    ...box.reviews.map((row) => `| ${row.ref} | ${row.kind} | ${row.author} | ${row.status} | ${row.paths.join(", ")} |`),
    "",
    "## Sealed receipts",
    "",
  ];
  for (const row of box.archive) {
    lines.push(`### ${row.subject.ref} · ${row.subject.decision}`, "", row.subject.paths.join(", "), "", `Category ${row.quantum.category}. ${row.quantum.algorithms.join(" + ")}. Seal checks: ${row.sealOk}.`, "");
  }
  if (!box.archive.length) lines.push("None yet.", "");
  return lines.join("\n");
}

export function toCsv(box) {
  const header = "desk,ref,kind,author,decision,paths,reason,seal";
  const rows = box.reviews.map((row) =>
    [box.deskId, row.ref, row.kind, row.author, row.status, row.paths.join(" "), row.reason, row.status === "APPROVED" ? "category-5" : ""].map(csv).join(","),
  );
  return [header, ...rows].join("\n");
}

function csv(value) {
  const text = String(value ?? "");
  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function toWordHtml(box) {
  const rows = box.reviews
    .map(
      (row) =>
        `<tr><td>${esc(row.ref)}</td><td>${esc(row.kind)}</td><td>${esc(row.author)}</td><td>${esc(row.status)}</td><td>${esc(row.paths.join(", "))}</td><td>${esc(row.analysis)}</td></tr>`,
    )
    .join("");
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Action Guard ${esc(box.deskId)}</title></head><body><h1>Action Guard lead desk — ${esc(box.deskId)}</h1><p>Private to this desk. Patch text is not in this file. Category-5 seal is ML-DSA-87 and SLH-DSA-SHA2-256f. Not a merge. Not a zero-knowledge proof.</p><table border="1" cellpadding="6"><tr><th>Ref</th><th>Kind</th><th>Author</th><th>Decision</th><th>Paths</th><th>Analysis</th></tr>${rows}</table></body></html>`;
}

function esc(value) {
  return String(value ?? "").replaceAll("&", "&").replaceAll("<", "<").replaceAll(">", ">");
}
