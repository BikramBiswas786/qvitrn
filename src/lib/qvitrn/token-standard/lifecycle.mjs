import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { canonicalBody } from "./keys.mjs";

const NEXT = {
  created: ["registered"],
  registered: ["active"],
  active: ["rotated", "suspended", "revoked"],
  rotated: ["revoked"],
  suspended: ["active", "revoked"],
  revoked: [],
};

function move(record, status) {
  if (!NEXT[record.status]?.includes(status)) throw new Error("status");
  return { ...record, status, events: [...record.events, { status }] };
}

export function openLifecycle(keyId) {
  if (typeof keyId !== "string" || !keyId.startsWith("qvitrn:key:")) throw new Error("key");
  return { keyId, status: "created", rotatedTo: "", recovery: [], events: [{ status: "created" }] };
}

export function registerKey(record) {
  return move(record, "registered");
}

export function activateKey(record) {
  return move(record, "active");
}

export function rotateKey(record, nextKeyId) {
  if (record.status !== "active") throw new Error("status");
  if (typeof nextKeyId !== "string" || !nextKeyId.startsWith("qvitrn:key:") || nextKeyId === record.keyId) throw new Error("key");
  return {
    ...record,
    status: "rotated",
    rotatedTo: nextKeyId,
    events: [...record.events, { status: "rotated", rotatedTo: nextKeyId }],
  };
}

export function suspendKey(record) {
  if (record.status !== "active") throw new Error("status");
  return move(record, "suspended");
}

export function revokeKey(record) {
  if (record.status === "revoked") throw new Error("status");
  return { ...record, status: "revoked", events: [...record.events, { status: "revoked" }] };
}

export function canAuthorize(record) {
  return record.status === "active";
}

export function recoveryId(officerKeyIds, threshold) {
  const officers = [...officerKeyIds].sort();
  const body = canonicalBody({ standard: "qvitrn-recovery-1", threshold, officers });
  return `qvitrn:recovery:${bytesToHex(sha256(new TextEncoder().encode(body)))}`;
}
