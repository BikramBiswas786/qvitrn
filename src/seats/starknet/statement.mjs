/**
 * Starknet seat statements, signing message, post-quantum binding, and on-chain record values.
 * Pure functions. Used in the browser and on the server.
 */
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, hexToBytes } from "@noble/hashes/utils.js";
import { SN_SEPOLIA } from "./config.mjs";

export const STATEMENT_TAG = "qvitrn/starknet-action-guard@1";
export const ONCHAIN_TAG = "qvitrn/starknet-onchain@1";
export const SIGN_TAG = "qvitrn/starknet-anchor@1";
export const BIND_TAG = "qvitrn/starknet-pq-bind@1";

const te = new TextEncoder();

/** @param {string} text */
function sha256Text(text) {
  return bytesToHex(sha256(te.encode(text)));
}

/** @param {string} hex */
export function sha256OfHex(hex) {
  return bytesToHex(sha256(hexToBytes(hex)));
}

/** Action Guard desk statement for the Starknet seat. @param {string[]} parts */
export function starknetStatement(parts) {
  return sha256Text([STATEMENT_TAG, ...parts.map((part) => String(part ?? ""))].join("\n"));
}

/** Product-page statement for the Starknet seat. @param {string} kind @param {string} label @param {string} [extra] */
export function starknetOnchainStatement(kind, label, extra = "") {
  return sha256Text([ONCHAIN_TAG, kind, label, extra].join("\n"));
}

/** 32-byte (sha256) or 48-byte (sha384) lowercase hex, else "". @param {unknown} value */
export function normalizeDigest(value) {
  const text = String(value ?? "").trim().toLowerCase().replace(/^0x/, "");
  return /^([0-9a-f]{64}|[0-9a-f]{96})$/.test(text) ? text : "";
}

/** @param {unknown} value */
export function cleanLabel(value) {
  return String(value ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 80) || "record";
}

/** @param {unknown} value */
export function cleanDeskId(value) {
  return String(value ?? "").replace(/[^A-Za-z0-9._\/-]/g, "").slice(0, 100);
}

/**
 * Exact bytes the browser signs with ML-DSA-65 and the server verifies.
 * @param {{ digest: string, label: string, deskId: string }} input
 */
export function signingText(input) {
  return [SIGN_TAG, SN_SEPOLIA, normalizeDigest(input.digest), cleanDeskId(input.deskId), cleanLabel(input.label)].join("\n");
}

/** @param {{ digest: string, label: string, deskId: string }} input */
export function signingMessage(input) {
  return te.encode(signingText(input));
}

/**
 * Hash that ties the digest to the ML-DSA public key and signature. Written on chain beside the digest.
 * @param {{ digest: string, publicKey: string, signature: string }} input
 */
export function bindingHash(input) {
  return sha256Text([BIND_TAG, normalizeDigest(input.digest), sha256OfHex(input.publicKey), sha256OfHex(input.signature)].join("\n"));
}

/**
 * Split a digest into u256 words: a sha256 digest is one word, a sha384 digest is a 32-byte word and a 16-byte word.
 * @param {string} digest
 */
export function digestWords(digest) {
  const hex = normalizeDigest(digest);
  if (!hex) throw new Error("The digest must be 32 or 48 bytes of hex.");
  const out = [];
  for (let i = 0; i < hex.length; i += 64) out.push(BigInt("0x" + hex.slice(i, i + 64)));
  return out;
}

/**
 * Values the record writes, in order: digest word(s), then the binding hash.
 * @param {{ digest: string, binding: string }} input
 */
export function recordValues(input) {
  return [...digestWords(input.digest), BigInt("0x" + input.binding)];
}

/** u256 as Cairo calldata [low, high], decimal strings. @param {bigint} value */
export function u256Calldata(value) {
  const mask = (1n << 128n) - 1n;
  return [(value & mask).toString(), (value >> 128n).toString()];
}

/** @param {bigint} value @param {number} [bytes] */
export function wordHex(value, bytes = 32) {
  return value.toString(16).padStart(bytes * 2, "0");
}
