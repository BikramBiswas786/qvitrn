import { OPERATOR_ID, TOPIC_ID } from "@/lib/qvitrn/constants";
import { JOB_SCHEMA, canonicalJobBytes, type Job } from "@/lib/qvitrn/job";
import { generateMlDsa65, signMlDsa65, verifyMlDsa65 } from "@/lib/qvitrn/mldsa";
import { toHex } from "@/lib/qvitrn/bytes";
import { signWithKey, twoKeySuccess, verifyWithKey, type ReleaserKey } from "./room-release";

export const HUB_SCHEMA = "qv-hub-receipt@1";

export type HubDesk = "counsel" | "pki" | "room";

export type HubLog = {
  network: "hedera-testnet";
  topicId: string;
  status: "anchored" | "not-written";
  sequence?: string;
  transactionId?: string;
  detail?: string;
};

export type HubSigner = {
  role: "claimant" | "releaser";
  name?: string;
  publicKey: string;
  signature: string;
  job: Job;
};

export type HubReceipt = {
  schema: typeof HUB_SCHEMA;
  desk: HubDesk;
  fileName: string;
  statement: string;
  sha384: string;
  signedAt: string;
  signers: HubSigner[];
  logs: HubLog[];
};

export type AnchorLike = {
  status: string;
  topicId?: string;
  sequence?: string | null;
  transactionId?: string;
  detail?: string;
  reason?: string;
};

const ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";

export function freshNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join("");
}

export function clampPurpose(text: string): string {
  const trimmed = text.trim().replace(/\s+/g, " ");
  return trimmed.slice(0, 160);
}

export function buildJob(tool: string, purpose: string, payloadSha384: string): Job {
  return {
    schema: JOB_SCHEMA,
    tool,
    payeeAccountId: OPERATOR_ID,
    computeUnits: 0,
    rateMicroUsd: 0,
    purpose: clampPurpose(purpose),
    nonce: freshNonce(),
    payloadSha384,
  };
}

export function signJob(job: Job, role: HubSigner["role"], name?: string): HubSigner {
  const keys = generateMlDsa65();
  const message = canonicalJobBytes(job);
  const signature = signMlDsa65(message, keys.secretKey);
  if (!verifyMlDsa65(signature, message, keys.publicKey)) {
    throw new Error("The signature did not verify.");
  }
  return {
    role,
    name,
    publicKey: toHex(keys.publicKey),
    signature: toHex(signature),
    job,
  };
}

/** Sign with a key the person already holds (desk 2). Never makes a key. */
export function signJobWithKey(job: Job, role: HubSigner["role"], key: ReleaserKey): HubSigner {
  const message = canonicalJobBytes(job);
  const signature = signWithKey(message, key);
  if (!verifyWithKey(signature, message, key.publicKey)) {
    throw new Error("The signature did not verify.");
  }
  return { role, name: key.name, publicKey: key.publicKey, signature, job };
}

export function logFromAnchor(result: AnchorLike): HubLog {
  if (result.status === "anchored" && result.sequence) {
    return {
      network: "hedera-testnet",
      topicId: result.topicId || TOPIC_ID,
      status: "anchored",
      sequence: result.sequence,
      transactionId: result.transactionId,
    };
  }
  const detail =
    result.status === "prepared"
      ? "Nothing was written. The operator key is not set. No sequence."
      : result.detail || result.reason || "Nothing was written. No sequence.";
  return {
    network: "hedera-testnet",
    topicId: TOPIC_ID,
    status: "not-written",
    detail,
  };
}

export function sentenceFor(logs: HubLog[], expected: number, keyFps?: [string, string]): string {
  const written = logs.filter((row) => row.status === "anchored" && row.sequence);
  if (written.length === expected && expected > 0) {
    return expected === 1
      ? "Signed with ML-DSA-65. This file's SHA-384 is on the public log."
      : keyFps
        ? twoKeySuccess(keyFps[0], keyFps[1])
        : "Two signatures are on the log. This page can't confirm who holds the keys.";
  }
  const first = logs.find((row) => row.status !== "anchored");
  return first?.detail || "Nothing was written. No sequence.";
}
