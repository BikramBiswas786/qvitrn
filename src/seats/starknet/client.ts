/**
 * Browser side of the Starknet seat. The ML-DSA-65 secret key is made here and kept in this
 * browser's localStorage. Only the public key and the signature are sent.
 */
import { LIVE_CONFIRM, STARKNET_CHAIN, STARKNET_SEAT, STORAGE_PREFIX } from "./config.mjs";
import { keyFingerprint, newKeyPair, signRecord } from "./pq.mjs";
import { cleanDeskId, cleanLabel, normalizeDigest } from "./statement.mjs";

type Keys = { publicKey: string; secretKey: string };
type StorageLike = { getItem(key: string): string | null; setItem(key: string, value: string): void };

export const KEY_STORAGE = `${STORAGE_PREFIX}browser`;

export function loadOrCreateKeys(storage: StorageLike = localStorage): Keys {
  try {
    const saved = JSON.parse(storage.getItem(KEY_STORAGE) || "null") as Keys | null;
    if (saved && /^[0-9a-f]+$/.test(saved.publicKey) && /^[0-9a-f]+$/.test(saved.secretKey)) return saved;
  } catch {
    /* make a new pair */
  }
  const keys = newKeyPair();
  try { storage.setItem(KEY_STORAGE, JSON.stringify(keys)); } catch { /* private mode keeps it for this page only */ }
  return keys;
}

export function browserKeyFingerprint(storage?: StorageLike) {
  return keyFingerprint(loadOrCreateKeys(storage).publicKey);
}

export type StarknetSessionState = { ok: boolean; configured?: boolean; active?: boolean; fingerprint?: string; expiresAt?: string; quotaDurable?: boolean; detail?: string };

export async function starknetSessionStatus(): Promise<StarknetSessionState> {
  const sent = await fetch("/api/rail/starknet/session", { method: "GET", credentials: "same-origin" });
  return ((await sent.json().catch(() => ({}))) as StarknetSessionState) || { ok: false };
}

export async function openStarknetSession(code: string, deskId = ""): Promise<StarknetSessionState> {
  const sent = await fetch("/api/rail/starknet/session", {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ chain: STARKNET_CHAIN, seat: STARKNET_SEAT, code, deskId: cleanDeskId(deskId), fingerprint: browserKeyFingerprint() }),
  });
  const body = (await sent.json().catch(() => ({}))) as StarknetSessionState;
  return { ...body, ok: sent.ok && body.ok !== false };
}

export async function closeStarknetSession(): Promise<StarknetSessionState> {
  const sent = await fetch("/api/rail/starknet/session", {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ chain: STARKNET_CHAIN, op: "close" }),
  });
  return (await sent.json().catch(() => ({ ok: false }))) as StarknetSessionState;
}

export type StarknetRecordResult = {
  ok: boolean;
  dryRun?: boolean;
  pending?: boolean;
  tx?: string;
  url?: string;
  digest: string;
  detail: string;
  pq?: { algorithm: string; verified: boolean; publicKeyFingerprint: string; binding: string };
  record?: { contract: string; entrypoint: string; values: string[]; tokensMoved: string };
};

/** Sign the exact digest in this browser, then ask the Starknet endpoint to verify and record it. */
export async function recordOnStarknet(input: { digest: string; label: string; deskId?: string; live?: boolean }): Promise<StarknetRecordResult> {
  const digest = normalizeDigest(input.digest);
  if (!digest) return { ok: false, digest: "", detail: "The digest must be 32 or 48 bytes of hex. Nothing was signed." };
  const label = cleanLabel(input.label);
  const deskId = cleanDeskId(input.deskId ?? "");
  const keys = loadOrCreateKeys();
  const signature = signRecord(keys.secretKey, { digest, label, deskId });
  const live = input.live !== false;
  let body: StarknetRecordResult;
  try {
    const sent = await fetch("/api/rail/starknet", {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        chain: STARKNET_CHAIN,
        seat: STARKNET_SEAT,
        digest,
        label,
        deskId,
        publicKey: keys.publicKey,
        signature,
        confirm: live ? LIVE_CONFIRM : undefined,
        dryRun: !live,
      }),
    });
    body = (await sent.json().catch(() => ({}))) as StarknetRecordResult;
    body.ok = sent.ok && body.ok !== false;
  } catch {
    body = { ok: false, digest, detail: "The Starknet endpoint could not be reached. Nothing was submitted." };
  }
  if (!body.detail) body.detail = "The Starknet endpoint did not answer.";
  body.digest = body.digest || digest;
  return body;
}
