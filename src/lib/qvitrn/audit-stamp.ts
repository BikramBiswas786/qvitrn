import { sha384Text } from "./hash";

/** Additive /stamp regulated audit-record modes (health/finance). Default remains document_stamp. */
export type AuditStampMode = "document" | "health-audit" | "finance-audit";

export const AUDIT_STAMP_MODES: { id: AuditStampMode; label: string }[] = [
  { id: "document", label: "document (default stamp)" },
  { id: "health-audit", label: "health-audit (HIPAA-style desk record)" },
  { id: "finance-audit", label: "finance-audit (regulated desk record)" },
];

export const AUDIT_STAMP_HONESTY =
  "Additive regulated audit-record schemas for /stamp. Digests only on HCS — no PHI/PII plaintext. Desk PoC labels, not a compliance certification.";

export const HEALTH_AUDIT_SCHEMA = "q-vitrn/health-audit@1";
export const FINANCE_AUDIT_SCHEMA = "q-vitrn/finance-audit@1";

export type HealthAuditRecord = {
  v: typeof HEALTH_AUDIT_SCHEMA;
  mode: "health-audit";
  subjectIdHash: string; // SHA-384 of subject id — never raw MRN
  encounterIdHash: string;
  recordType: "encounter" | "lab" | "medication" | "consent";
  payloadSha384: string;
  jurisdiction: string;
  nonce: string;
};

export type FinanceAuditRecord = {
  v: typeof FINANCE_AUDIT_SCHEMA;
  mode: "finance-audit";
  accountIdHash: string;
  instrument: "transfer" | "trade" | "kyc-attestation" | "sar-stub";
  amountBucket: string; // e.g. "1-10" — no exact amount required
  payloadSha384: string;
  jurisdiction: string;
  nonce: string;
};

export function healthCanonical(r: HealthAuditRecord): string {
  return [
    HEALTH_AUDIT_SCHEMA,
    r.subjectIdHash,
    r.encounterIdHash,
    r.recordType,
    r.payloadSha384,
    r.jurisdiction,
    r.nonce,
  ].join("\n");
}

export function financeCanonical(r: FinanceAuditRecord): string {
  return [
    FINANCE_AUDIT_SCHEMA,
    r.accountIdHash,
    r.instrument,
    r.amountBucket,
    r.payloadSha384,
    r.jurisdiction,
    r.nonce,
  ].join("\n");
}

export function hashSubject(raw: string): string {
  return sha384Text(`q-vitrn/subject\n${raw}`);
}
