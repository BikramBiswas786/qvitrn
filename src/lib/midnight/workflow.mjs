/**
 * Application workflow for one Midnight Preview receipt.
 *
 * The application verifies ML-DSA-65 and SLH-DSA-SHA2-128s.
 * Compact bindHash recomputes one binding. It does not verify those signatures.
 * A binding match is not a successful receipt unless the application checks passed.
 *
 * Canonical preimage, exactly 96 bytes, no length prefix, no truncation:
 *   SHA-256( domain32 || fileHash32 || statement32 )
 * domain32 is the UTF-8 of "qvitrn/midnight-bind@1" then zero bytes, 32 bytes total.
 * fileHash32 is SHA-256 of JSON.stringify(seal): UTF-8, no extra space, no trailing newline.
 * statement32 is the 32-byte epoch statement field, decoded as lowercase hex.
 * A value that is not 64 hex characters is rejected. Nothing is padded or shortened.
 * Domain version is qvitrn/midnight-bind@1. A different domain is a different binding.
 *
 * Replay: the same pair hashes to the same binding. The contract overwrites its three
 * fields. A second submission is a separate transaction. This record is one indexed call.
 */
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { BIND_HASH_CELL } from "./commitment.mjs";
import { epochPublicCheck } from "./epoch.mjs";
import { sealFileText } from "./layers.mjs";

export const BIND_DOMAIN = "qvitrn/midnight-bind@1";
export const BIND_DOMAIN_BYTES = 32;
export const CLAIM = "Q-VITRN verifies ML-DSA and SLH-DSA receipts in the application layer and uses a Midnight Compact contract to recompute and store a domain-separated binding between the canonical file hash and statement. Midnight does not currently verify those PQ signatures inside this Compact flow, and wallet transaction authorization remains separate.";

const te = new TextEncoder();

export function domainBytes(domain = BIND_DOMAIN) {
  const encoded = te.encode(domain);
  if (encoded.length > BIND_DOMAIN_BYTES) throw new Error("domain longer than 32 bytes");
  const out = new Uint8Array(BIND_DOMAIN_BYTES);
  out.set(encoded, 0);
  return out;
}

/** @param {string} hexText */
export function exact32(hexText) {
  const text = String(hexText || "").trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(text)) throw new Error("expected exactly 32 bytes");
  const out = new Uint8Array(32);
  for (let i = 0; i < 32; i += 1) out[i] = Number.parseInt(text.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function concat(parts) {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

/** SHA-256 of the 96-byte preimage. Rejects any length other than 32 bytes. */
export function bindHashOf(fileHashHex, statementHex, domain = BIND_DOMAIN) {
  return bytesToHex(sha256(concat([domainBytes(domain), exact32(fileHashHex), exact32(statementHex)])));
}

/**
 * @param {object} seal
 * @param {{ readBack?: string, cell?: typeof BIND_HASH_CELL }} [options]
 */
export function prepareReceipt(seal, options = {}) {
  const cell = options.cell || BIND_HASH_CELL;
  const check = epochPublicCheck(seal);
  const applicationOk = check.statementMatches === true && check.mlDsa65 === true && check.slhDsaSha2_128s === true && check.wots === true;
  if (!applicationOk) {
    return {
      ok: false,
      application: "rejected",
      midnight: "not-submitted",
      endToEnd: false,
      check,
      evidence: null,
    };
  }
  const fileText = sealFileText(seal);
  const fileHash = bytesToHex(sha256(te.encode(fileText)));
  const statement = String(seal.statement || "").toLowerCase();
  const binding = bindHashOf(fileHash, statement);
  const readBack = String(options.readBack || "").toLowerCase();
  const samePair = fileHash === cell.fileHash && statement === cell.statement && binding === cell.binding;
  const readBackOk = readBack ? readBack === binding : samePair;
  const midnight = samePair && readBackOk ? "confirmed-on-preview" : "not-submitted";
  const evidence = {
    v: "qvitrn/midnight-evidence@1",
    network: "Midnight Preview",
    demo: true,
    unaudited: true,
    production: false,
    contract: "bindHash",
    contractVersion: "qvitrn/midnight-bind@1",
    address: cell.address,
    domain: BIND_DOMAIN,
    domainEncoding: "UTF-8, zero-padded to 32 bytes, no length prefix",
    fileHash,
    fileHashAlgorithm: "SHA-256",
    filePreimage: "JSON.stringify of the public receipt. UTF-8. No extra space. No trailing newline.",
    statement,
    statementBytes: 32,
    binding,
    bindingAlgorithm: "SHA-256(domain32 || fileHash32 || statement32)",
    pq: {
      mlDsa65: { parameterSet: "ML-DSA-65", verified: check.mlDsa65 === true },
      slhDsaSha2_128s: { parameterSet: "SLH-DSA-SHA2-128s", verified: check.slhDsaSha2_128s === true },
      mlKem768: { parameterSet: "ML-KEM-768", result: "ciphertext is inside the statement. The secret is not in this file." },
      wots: { algorithm: "WOTS-SHA256", verified: check.wots === true },
    },
    application: "verified-locally",
    midnight,
    transaction: midnight === "confirmed-on-preview" ? cell.callTx : null,
    block: midnight === "confirmed-on-preview" ? cell.callBlock : null,
    timestamp: new Date().toISOString(),
    replay: "The same pair hashes to the same binding. The contract overwrites its fields. A later call is a separate transaction. This record is one indexed call.",
    limitations: CLAIM,
    ed25519: "Classical signature check. Deployed. Proof not completed.",
  };
  return {
    ok: true,
    application: "verified-locally",
    midnight,
    endToEnd: midnight === "confirmed-on-preview",
    fileHash,
    statement,
    binding,
    check,
    evidence,
  };
}

/** A binding match is not a receipt unless the application already verified the signatures. */
export function presentReceipt(applicationOk, expected, readBack) {
  if (applicationOk !== true) return { ok: false, reason: "application verification failed" };
  if (String(expected || "").toLowerCase() !== String(readBack || "").toLowerCase()) return { ok: false, reason: "read-back does not match" };
  if (!/^[0-9a-f]{64}$/.test(String(expected || "").toLowerCase())) return { ok: false, reason: "binding is not 32 bytes" };
  return { ok: true, reason: "application verified and binding matched" };
}
