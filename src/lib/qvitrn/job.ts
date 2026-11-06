import { PAYEES, SHA384_HEX } from "./constants";
import { utf8 } from "./bytes";

export const JOB_SCHEMA = "q-vitrn/job@1";
export const MAX_JOB_GROSS = 1_000_000;

const TOOL_RE = /^[a-z][a-z0-9_]{0,63}$/;
const PAYEE_RE = /^0\.0\.[1-9][0-9]{0,9}$/;
const NONCE_RE = /^[A-Za-z0-9_-]{8,64}$/;
const DIGEST_RE = /^[0-9a-f]{96}$/;

const ALLOWED = new Set<string>(PAYEES.map((item) => item.id));

export type Job = {
  schema: typeof JOB_SCHEMA;
  tool: string;
  payeeAccountId: string;
  computeUnits: number;
  rateMicroUsd: number;
  purpose: string;
  nonce: string;
  payloadSha384: string;
};

export function parseJob(input: unknown): { ok: true; job: Job } | { ok: false; detail: string } {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, detail: "Job must be an object." };
  }
  const raw = input as Record<string, unknown>;
  if (raw.schema !== JOB_SCHEMA) return { ok: false, detail: "Wrong job schema." };
  if (typeof raw.tool !== "string" || !TOOL_RE.test(raw.tool)) {
    return { ok: false, detail: "Tool id is not valid." };
  }
  if (typeof raw.payeeAccountId !== "string" || !PAYEE_RE.test(raw.payeeAccountId) || !ALLOWED.has(raw.payeeAccountId)) {
    return { ok: false, detail: "Payee is not one of the associated testnet desks." };
  }
  if (!Number.isSafeInteger(raw.computeUnits) || (raw.computeUnits as number) < 0) {
    return { ok: false, detail: "Compute units must be a non-negative integer." };
  }
  if (!Number.isSafeInteger(raw.rateMicroUsd) || (raw.rateMicroUsd as number) < 0) {
    return { ok: false, detail: "Rate must be an integer count of micro-USD." };
  }
  if (typeof raw.purpose !== "string") return { ok: false, detail: "Purpose must be text." };
  const purpose = raw.purpose.trim();
  if (purpose.length < 1 || purpose.length > 160) {
    return { ok: false, detail: "Purpose must be 1 to 160 characters." };
  }
  if (typeof raw.nonce !== "string" || !NONCE_RE.test(raw.nonce)) {
    return { ok: false, detail: "Nonce must be 8 to 64 letters, digits, _ or -." };
  }
  if (typeof raw.payloadSha384 !== "string" || !DIGEST_RE.test(raw.payloadSha384) || raw.payloadSha384.length !== SHA384_HEX) {
    return { ok: false, detail: "payloadSha384 must be lowercase SHA-384 hex." };
  }
  return {
    ok: true,
    job: {
      schema: JOB_SCHEMA,
      tool: raw.tool,
      payeeAccountId: raw.payeeAccountId,
      computeUnits: raw.computeUnits as number,
      rateMicroUsd: raw.rateMicroUsd as number,
      purpose,
      nonce: raw.nonce,
      payloadSha384: raw.payloadSha384,
    },
  };
}

export function canonicalJobJson(job: Job): string {
  return JSON.stringify({
    schema: job.schema,
    tool: job.tool,
    payeeAccountId: job.payeeAccountId,
    computeUnits: job.computeUnits,
    rateMicroUsd: job.rateMicroUsd,
    purpose: job.purpose,
    nonce: job.nonce,
    payloadSha384: job.payloadSha384,
  });
}

export function canonicalJobBytes(job: Job): Uint8Array {
  return utf8(canonicalJobJson(job));
}
