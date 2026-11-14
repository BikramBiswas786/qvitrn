/**
 * qv-trust-anchor@1: a trust root's owner fingerprint and digest, announced on the witness topic.
 *
 * The witness topic (0.0.11384804) has no admin key and a submit key, so only its key holders can write
 * to it and nothing written there can be changed or deleted. A verifier that holds a trust-root file
 * reads the anchor from a public Hedera mirror, checks that the file hashes to the announced digest and
 * that its owner is the announced owner, and then checks the owner's two signatures. The owner
 * fingerprint comes from the ledger, not from the file and not from this site.
 */
import { sha384 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { canonical } from "../continuity/envelope.mjs";
import { mirrorClient } from "../../../scripts/seal/seal-core.mjs";
import { verifyTrustRoot, WITNESS_TOPIC } from "./trust.mjs";

export const ANCHOR_TYPE = "qv-trust-anchor@1";
export const ANCHOR_TOPIC = WITNESS_TOPIC;
export const DEFAULT_MIRROR = "https://testnet.mirrornode.hedera.com";
const te = new TextEncoder();

/** SHA-384 over the canonical trust root, signatures included. @param {any} root */
export function trustDigest(root) {
  return `sha384:${bytesToHex(sha384(te.encode(canonical(root))))}`;
}

/**
 * The one message announced on the witness topic. Under 1,024 bytes, so one HCS message.
 * @param {any} root
 */
export function anchorText(root) {
  if (!root?.ownerFingerprint || !root?.signatures) throw new Error("a signed trust root is required");
  const text = JSON.stringify({ v: ANCHOR_TYPE, owner: root.ownerFingerprint, root: trustDigest(root), label: String(root.label ?? "").slice(0, 64), seq: root.seq });
  if (te.encode(text).length >= 1024) throw new Error("anchor too long");
  return text;
}

/** @param {string} text */
export function parseAnchor(text) {
  let a;
  try {
    a = JSON.parse(text);
  } catch {
    return null;
  }
  if (a?.v !== ANCHOR_TYPE || !/^sha384:[0-9a-f]{96}$/.test(a.owner ?? "") || !/^sha384:[0-9a-f]{96}$/.test(a.root ?? "") || !Number.isInteger(a.seq)) return null;
  return /** @type {{ v: string, owner: string, root: string, label: string, seq: number }} */ (a);
}

/**
 * Read one anchor from the mirror. Only the witness topic is accepted.
 * @param {{ seq: number | string, mirror?: string, topic?: string, fetchImpl?: any }} ref
 */
export async function readAnchor(ref) {
  const topic = ref.topic ?? ANCHOR_TOPIC;
  if (topic !== ANCHOR_TOPIC) return { ok: false, detail: `anchors are read from the witness topic ${ANCHOR_TOPIC} only` };
  const seq = Number(ref.seq);
  if (!Number.isInteger(seq) || seq < 1) return { ok: false, detail: "anchor sequence is not a number" };
  /** @type {{ message?: string, consensus_timestamp?: string, chunk_info?: { total?: number } | null } | null} */
  let row;
  try {
    row = await mirrorClient(ref.mirror ?? DEFAULT_MIRROR, ref.fetchImpl).get(`/api/v1/topics/${topic}/messages/${seq}`);
  } catch (error) {
    return { ok: false, detail: error instanceof Error ? error.message : "mirror unreachable" };
  }
  if (!row?.message) return { ok: false, detail: `${topic}#${seq} is not on the mirror` };
  if (row.chunk_info && row.chunk_info.total !== 1) return { ok: false, detail: "an anchor is one message" };
  const text = new TextDecoder().decode(Uint8Array.from(atob(row.message), (c) => c.charCodeAt(0)));
  const anchor = parseAnchor(text);
  if (!anchor) return { ok: false, detail: `${topic}#${seq} is not a ${ANCHOR_TYPE} message` };
  return { ok: true, anchor, topic, seq, consensus: String(row.consensus_timestamp ?? "") };
}

/** @param {string} ts */
function isoOf(ts) {
  const s = Number(String(ts).split(".")[0]);
  return Number.isFinite(s) && s > 0 ? new Date(s * 1000).toISOString() : "unknown time";
}

/**
 * A trust whose owner fingerprint was read from the ledger. Pass the result's `trust` wherever a trust
 * root is taken; verifiers label a pass under it "ledger-pinned".
 * @param {any} root the trust-root file @param {{ seq: number | string, mirror?: string, topic?: string, fetchImpl?: any }} ref
 */
export async function ledgerTrust(root, ref) {
  const read = await readAnchor(ref);
  if (!read.ok || !read.anchor) return { ok: false, detail: read.detail ?? "anchor not found" };
  const { anchor } = read;
  if (anchor.root !== trustDigest(root)) return { ok: false, detail: "this trust-root file is not the one announced on the ledger" };
  if (anchor.owner !== root?.ownerFingerprint) return { ok: false, detail: "the trust root's owner is not the announced owner" };
  const checked = verifyTrustRoot(root, anchor.owner);
  if (!checked.ok) return { ok: false, detail: checked.detail };
  const ledger = { topic: read.topic, seq: read.seq, consensus: read.consensus, at: isoOf(read.consensus) };
  return {
    ok: true,
    trust: { root, ownerFingerprint: anchor.owner, ledger },
    ledger,
    detail: `owner fingerprint read from the witness topic ${read.topic}#${read.seq} (${ledger.at}); the trust-root file hashes to the announced digest`,
  };
}

/** "ledger-pinned" when the trust came from ledgerTrust, else "pinned". @param {any} trust */
export function pinLabel(trust) {
  return trust?.ledger ? "ledger-pinned" : "pinned";
}
