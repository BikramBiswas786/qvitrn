/**
 * Desk 2 (data room) key handling and copy.
 *
 * Self-contained on purpose: it imports only @noble so the node test runner can load it.
 * A key is created once per releaser name, kept in memory for the life of the tab, and
 * has to be backed up by the person before it can sign. Nothing is written to
 * localStorage, sessionStorage, cookies or the server.
 */
import { sha384 } from "@noble/hashes/sha2.js";
import { bytesToHex, hexToBytes } from "@noble/hashes/utils.js";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { hubReceiptV2Canonical } from "./evidence.mjs";

export const KEY_FILE_SCHEMA = "qv-hub-key@1";
const PUBLIC_KEY_BYTES = 1952;
const SECRET_KEY_BYTES = 4032;
const SIGNATURE_BYTES = 3309;

export const KEY_FILE_WARNING =
  "Keep this file private. Anyone who has it can sign as this key. This page cannot recover a lost key, and it keeps no copy.";

export type ReleaserKey = {
  name: string;
  publicKey: string;
  secretKey: string;
  createdAt: string;
  /** True once the person has downloaded the key file, or loaded one. */
  backedUp: boolean;
};

export function createReleaserKey(name: string): ReleaserKey {
  const seed = crypto.getRandomValues(new Uint8Array(32));
  const keys = ml_dsa65.keygen(seed);
  return {
    name,
    publicKey: bytesToHex(keys.publicKey),
    secretKey: bytesToHex(keys.secretKey),
    createdAt: new Date().toISOString(),
    backedUp: false,
  };
}

export function signWithKey(message: Uint8Array, key: Pick<ReleaserKey, "secretKey">): string {
  const secret = hexToBytes(key.secretKey);
  if (secret.length !== SECRET_KEY_BYTES) throw new Error("Secret key length is not ML-DSA-65.");
  const signature = ml_dsa65.sign(message, secret, { extraEntropy: false });
  if (signature.length !== SIGNATURE_BYTES) throw new Error("Signature length is not ML-DSA-65.");
  return bytesToHex(signature);
}

export function verifyWithKey(signatureHex: string, message: Uint8Array, publicKeyHex: string): boolean {
  try {
    const signature = hexToBytes(signatureHex);
    const publicKey = hexToBytes(publicKeyHex);
    if (publicKey.length !== PUBLIC_KEY_BYTES || signature.length !== SIGNATURE_BYTES) return false;
    return ml_dsa65.verify(signature, message, publicKey);
  } catch {
    return false;
  }
}

type SealSigner = {
  role: "claimant" | "releaser";
  name?: string;
  publicKey: string;
  signature: string;
  job: {
    schema: string;
    tool: string;
    payeeAccountId: string;
    computeUnits: number;
    rateMicroUsd: number;
    purpose: string;
    nonce: string;
    payloadSha384: string;
  };
};

type SealLog = {
  network: "hedera-testnet";
  topicId: string;
  status: "anchored" | "not-written";
  sequence?: string;
  transactionId?: string;
  detail?: string;
};

/** Every listed key signs the same qv-hub-receipt@2 bytes. */
export function sealHubReceipt<T extends SealSigner>(
  body: { desk: "counsel" | "pki" | "room"; fileName: string; statement: string; sha384: string; signedAt: string; logs: SealLog[] },
  signers: T[],
  keys: Array<Pick<ReleaserKey, "publicKey" | "secretKey">>,
): { schema: "qv-hub-receipt@2"; signers: Array<T & { receiptSignature: string }> } & typeof body {
  const unsigned = { ...body, schema: "qv-hub-receipt@2" as const, signers };
  const canonical = new TextEncoder().encode(hubReceiptV2Canonical(unsigned));
  const sealed = signers.map((signer) => {
    const key = keys.find((item) => item.publicKey.toLowerCase() === signer.publicKey.toLowerCase());
    if (!key) throw new Error("A signing key is no longer in this tab. The receipt was not sealed.");
    const receiptSignature = signWithKey(canonical, key);
    if (!verifyWithKey(receiptSignature, canonical, key.publicKey)) {
      throw new Error("The receipt signature did not verify.");
    }
    return { ...signer, receiptSignature };
  });
  return { ...unsigned, signers: sealed };
}

/** Full SHA-384 of the public key bytes, lowercase hex. */
export function keyFingerprint(publicKeyHex: string): string {
  return bytesToHex(sha384(hexToBytes(publicKeyHex)));
}

/** "ab12…cd34": first four and last four hex characters. */
export function shortFp(hex: string): string {
  const clean = hex.toLowerCase();
  return clean.length <= 8 ? clean : `${clean.slice(0, 4)}…${clean.slice(-4)}`;
}

/** Distinct public keys among the signers. The same key signing twice is one key. */
export function distinctKeys(signers: Array<{ publicKey: string }>): string[] {
  return [...new Set(signers.map((item) => item.publicKey.toLowerCase()))];
}

export function twoKeySuccess(fp1: string, fp2: string): string {
  return `Two distinct keys signed this release: ${fp1} and ${fp2}. This page can't confirm they belong to two different people.`;
}

export const SAME_KEY_REFUSAL = "A second signature from the same key is refused. Use a different key.";

export const DESK2_COPY = {
  kicker: "Two-key release record",
  title: "Two-key release",
  lede: "Two distinct keys sign this file, one after the other. Both fingerprints are written to the public test log. This page can't confirm the keys belong to two different people. Each key is made in this browser and kept in this tab only: download its backup file, because this page keeps no copy. No viewer list, no watermark, no open tracking.",
  idle: "Add two key holders, then choose the file.",
  nameLabel: "Key holder name",
  addButton: "Add key holder",
  holderNote: "The name is a local label only. It is not proof of identity.",
  keyDisclaimer: "This signature is from the key in this browser. It does not prove who is at the keyboard.",
  firstSigned: (fp: string) => `Key ${fp} signed. A second, different key still has to sign.`,
  bothSigned: "Two distinct keys have signed. You can write both fingerprints to the test log.",
  partial:
    "Only one of the two fingerprints was recorded. This release is not complete. Try the write again when the test log is accepting messages, or start over.",
} as const;

const IST_TIME = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

export function istClock(at: Date): string {
  return IST_TIME.format(at);
}

export function approvalCopy(input: { index: number; fileName: string; fingerprint: string; room: string; at: Date }): string {
  return `Approval ${input.index} of 2. You're signing: ${input.fileName}, fingerprint ${input.fingerprint}, room '${input.room}', at ${istClock(input.at)} IST.`;
}

export function exportKeyFile(key: ReleaserKey): string {
  return JSON.stringify(
    {
      schema: KEY_FILE_SCHEMA,
      algorithm: "ML-DSA-65",
      name: key.name,
      createdAt: key.createdAt,
      fingerprintSha384: keyFingerprint(key.publicKey),
      publicKey: key.publicKey,
      secretKey: key.secretKey,
      warning: KEY_FILE_WARNING,
    },
    null,
    2,
  );
}

export function parseKeyFile(text: string): { ok: true; key: ReleaserKey } | { ok: false; detail: string } {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, detail: "That is not a key file." };
  }
  if (!raw || typeof raw !== "object") return { ok: false, detail: "That is not a key file." };
  const row = raw as Record<string, unknown>;
  if (row.schema !== KEY_FILE_SCHEMA || row.algorithm !== "ML-DSA-65") return { ok: false, detail: "That is not a Q-VITRN ML-DSA-65 key file." };
  if (typeof row.publicKey !== "string" || typeof row.secretKey !== "string") return { ok: false, detail: "The key file is missing a key." };
  let pub: Uint8Array;
  let sec: Uint8Array;
  try {
    pub = hexToBytes(row.publicKey);
    sec = hexToBytes(row.secretKey);
  } catch {
    return { ok: false, detail: "The key file has an unreadable key." };
  }
  if (pub.length !== PUBLIC_KEY_BYTES || sec.length !== SECRET_KEY_BYTES) return { ok: false, detail: "The key file has the wrong key size." };
  const probe = new TextEncoder().encode("qv-hub-key-check");
  try {
    const sig = ml_dsa65.sign(probe, sec, { extraEntropy: false });
    if (!ml_dsa65.verify(sig, probe, pub)) return { ok: false, detail: "The secret key does not match the public key." };
  } catch {
    return { ok: false, detail: "The secret key does not match the public key." };
  }
  const name = typeof row.name === "string" ? row.name.slice(0, 80) : "";
  const createdAt = typeof row.createdAt === "string" ? row.createdAt : new Date().toISOString();
  return { ok: true, key: { name, publicKey: row.publicKey.toLowerCase(), secretKey: row.secretKey.toLowerCase(), createdAt, backedUp: true } };
}

// Session store: module memory only. It lasts until the tab is closed or reloaded.
const sessionKeys = new Map<string, ReleaserKey>();

export function getSessionKey(name: string): ReleaserKey | undefined {
  return sessionKeys.get(name);
}

export function setSessionKey(key: ReleaserKey): void {
  sessionKeys.set(key.name, key);
}

export function markBackedUp(name: string): ReleaserKey | undefined {
  const key = sessionKeys.get(name);
  if (!key) return undefined;
  const next = { ...key, backedUp: true };
  sessionKeys.set(name, next);
  return next;
}

export function clearSessionKeys(): void {
  sessionKeys.clear();
}
