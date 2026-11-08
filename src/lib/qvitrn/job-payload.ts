import { sha384Text } from "./hash";

export const AI_JOB_SCHEMA = "q-vitrn/ai-job@1" as const;
export const JOB_RECEIPT_TOOL = "job_receipt" as const;
export const JOB_RECEIPT_PURPOSE = "Job receipt";
export const JOB_RECEIPT_PRICE_QVUSD = 1;

const DIGEST_RE = /^[0-9a-f]{96}$/;
const ACCOUNT_RE = /^0\.0\.[1-9][0-9]{0,9}$/;

export type AiJobFields = {
  promptSha384: string;
  modelSha384: string;
  outputSha384: string;
};

export type RecordJobInput = {
  prompt?: unknown;
  model?: unknown;
  output?: unknown;
  promptHash?: unknown;
  modelHash?: unknown;
  outputHash?: unknown;
  payerAccountId?: unknown;
};

function asOptionalText(value: unknown, label: string): { ok: true; text: string | null } | { ok: false; detail: string } {
  if (value === undefined || value === null || value === "") return { ok: true, text: null };
  if (typeof value !== "string") return { ok: false, detail: `${label} must be text.` };
  if (value.length > 200_000) return { ok: false, detail: `${label} is too long.` };
  return { ok: true, text: value };
}

function asOptionalDigest(value: unknown, label: string): { ok: true; digest: string | null } | { ok: false; detail: string } {
  if (value === undefined || value === null || value === "") return { ok: true, digest: null };
  if (typeof value !== "string") return { ok: false, detail: `${label} must be hex.` };
  const digest = value.replace(/^0x/, "").toLowerCase();
  if (!DIGEST_RE.test(digest)) return { ok: false, detail: `${label} must be lowercase SHA-384 hex.` };
  return { ok: true, digest };
}

function resolveField(
  text: string | null,
  digest: string | null,
  label: string,
): { ok: true; digest: string } | { ok: false; detail: string } {
  if (text !== null && digest !== null) {
    const computed = sha384Text(text);
    if (computed !== digest) return { ok: false, detail: `${label} text does not match its hash.` };
    return { ok: true, digest };
  }
  if (text !== null) return { ok: true, digest: sha384Text(text) };
  if (digest !== null) return { ok: true, digest };
  return { ok: false, detail: `Need ${label} or ${label}Hash.` };
}

/** Canonical AI job document. Hashes only — raw prompt/model/output stay off the topic. */
export function canonicalAiJobJson(fields: AiJobFields): string {
  return JSON.stringify({
    v: AI_JOB_SCHEMA,
    promptSha384: fields.promptSha384,
    modelSha384: fields.modelSha384,
    outputSha384: fields.outputSha384,
  });
}

export function aiJobPayloadSha384(fields: AiJobFields): string {
  return sha384Text(canonicalAiJobJson(fields));
}

export function parseRecordJobInput(
  input: RecordJobInput,
):
  | { ok: true; fields: AiJobFields; payerAccountId: string | null }
  | { ok: false; detail: string } {
  const prompt = asOptionalText(input.prompt, "prompt");
  if (!prompt.ok) return prompt;
  const model = asOptionalText(input.model, "model");
  if (!model.ok) return model;
  const output = asOptionalText(input.output, "output");
  if (!output.ok) return output;
  const promptHash = asOptionalDigest(input.promptHash, "promptHash");
  if (!promptHash.ok) return promptHash;
  const modelHash = asOptionalDigest(input.modelHash, "modelHash");
  if (!modelHash.ok) return modelHash;
  const outputHash = asOptionalDigest(input.outputHash, "outputHash");
  if (!outputHash.ok) return outputHash;

  const promptField = resolveField(prompt.text, promptHash.digest, "prompt");
  if (!promptField.ok) return promptField;
  const modelField = resolveField(model.text, modelHash.digest, "model");
  if (!modelField.ok) return modelField;
  const outputField = resolveField(output.text, outputHash.digest, "output");
  if (!outputField.ok) return outputField;

  let payerAccountId: string | null = null;
  if (input.payerAccountId !== undefined && input.payerAccountId !== null && input.payerAccountId !== "") {
    if (typeof input.payerAccountId !== "string" || !ACCOUNT_RE.test(input.payerAccountId)) {
      return { ok: false, detail: "payerAccountId must look like 0.0.123." };
    }
    payerAccountId = input.payerAccountId;
  }

  return {
    ok: true,
    fields: {
      promptSha384: promptField.digest,
      modelSha384: modelField.digest,
      outputSha384: outputField.digest,
    },
    payerAccountId,
  };
}
