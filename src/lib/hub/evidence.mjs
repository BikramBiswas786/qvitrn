/**
 * Evidence desk verdict logic, moved out of src/routes/hub.evidence.tsx unchanged so it can be
 * tested without a browser. Same strings, same checks, same order as the component at 4d39887.
 * `lookup` is the mirror read (checkSeal in the app, a mock in tests).
 */
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { sha384 } from "@noble/hashes/sha2.js";
import { bytesToHex, hexToBytes } from "@noble/hashes/utils.js";
import { existedCanonical, inventoryCanonical } from "./desk.mjs";

export const HUB_SCHEMA_V1 = "qv-hub-receipt@1";

const encoder = new TextEncoder();

/** @param {string} text */
export function sha384Text(text) {
  return bytesToHex(sha384(encoder.encode(text)));
}

/** @param {Uint8Array} bytes */
export function sha384Bytes(bytes) {
  return bytesToHex(sha384(bytes));
}

/** Same field order as canonicalJobJson in src/lib/qvitrn/job.ts. @param {any} job */
export function canonicalJobText(job) {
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

/** @param {string} signatureHex @param {Uint8Array} message @param {string} publicKeyHex */
export function verifyHex(signatureHex, message, publicKeyHex) {
  try {
    return ml_dsa65.verify(hexToBytes(signatureHex), message, hexToBytes(publicKeyHex));
  } catch {
    return false;
  }
}

/** @param {any} value */
function isHub(value) {
  if (!value || typeof value !== "object") return false;
  return value.schema === HUB_SCHEMA_V1 && Array.isArray(value.signers) && Array.isArray(value.logs) && typeof value.sha384 === "string";
}

/** @param {any} receipt */
function messageFor(receipt) {
  if (receipt.schema === "qv-existed@1" && receipt.file && receipt.sha384 && receipt.claim && receipt.at) {
    return existedCanonical({ fileName: receipt.file, sha384: receipt.sha384, claim: receipt.claim, at: receipt.at });
  }
  if (receipt.schema === "qv-pki-inventory@1" && Array.isArray(receipt.rows)) return inventoryCanonical(receipt.rows);
  return "";
}

const NO_MATCH = "No match. The signature is wrong, or this hash is not on the log.";

/**
 * @param {{ raw: string, file?: { sha384: string, text: string } | null, lookup?: (q: { digest: string, sequence: string }) => Promise<any> }} input
 */
export async function evaluateEvidence(input) {
  const out = { sentence: "Drop the receipt, then the file.", rows: { signature: "Not checked", file: "Not checked", log: "Not checked" }, needFile: false, receipt: null };
  /** @type {any} */
  let parsed;
  try {
    parsed = JSON.parse(input.raw);
  } catch {
    return { ...out, sentence: "That text is not a receipt." };
  }
  let lattice;
  if (isHub(parsed)) {
    const good = parsed.signers.every((/** @type {any} */ signer) => verifyHex(signer.signature, encoder.encode(canonicalJobText(signer.job)), signer.publicKey));
    const distinct = new Set(parsed.signers.map((/** @type {any} */ item) => item.publicKey)).size;
    const enough = parsed.desk === "room" ? distinct >= 2 && parsed.signers.length >= 2 : parsed.signers.length >= 1;
    lattice = good && enough ? "Matches" : "Refused";
    out.receipt = parsed;
    out.needFile = true;
    out.rows = { signature: lattice, file: "Not checked", log: parsed.logs.some((/** @type {any} */ row) => row.sequence) ? "Waiting on the file" : "Not written" };
    out.sentence = good && enough ? "Signature matches. Drop the same file." : NO_MATCH;
    if (!input.file) return out;
    const sha = input.file.sha384;
    const same = sha === parsed.sha384;
    out.rows.file = same ? "Matches" : "Different file";
    if (!same || lattice !== "Matches") {
      out.rows.log = "Not checked";
      out.sentence = NO_MATCH;
      return out;
    }
    const sequences = parsed.logs.map((/** @type {any} */ row) => row.sequence).filter(Boolean);
    if (sequences.length < (parsed.desk === "room" ? 2 : 1)) {
      out.rows.log = "Not written";
      out.sentence = NO_MATCH;
      return out;
    }
    const hits = [];
    for (const sequence of sequences) {
      const found = input.lookup ? await input.lookup({ digest: sha, sequence }) : { ok: false };
      if (found.ok && found.hits.some((/** @type {any} */ hit) => hit.sequence === Number(sequence))) hits.push(sequence);
    }
    if (hits.length === sequences.length) {
      out.rows.log = hits.map((item) => `Sequence ${item}`).join(", ");
      out.sentence = "Signature matches and this hash is on the log.";
      return out;
    }
    out.rows.log = "Not shown yet";
    out.sentence = `The signature matches. The mirror has not shown sequence ${sequences.join(", ")} yet.`;
    return out;
  }
  if (!parsed || !parsed.publicKey || !parsed.signature) return { ...out, sentence: "This file has no public key or signature." };
  const message = messageFor(parsed);
  if (!message) return { ...out, sentence: "This receipt is not a hub receipt, an existence proof, or a PKI inventory." };
  const ok = verifyHex(parsed.signature, encoder.encode(message), parsed.publicKey);
  lattice = ok ? "Matches" : "Refused";
  out.receipt = parsed;
  out.rows = { signature: lattice, file: parsed.sha384 ? "Not checked" : "No file hash", log: "Not written" };
  out.needFile = Boolean(parsed.sha384);
  out.sentence = ok ? "Signature matches. The public log has no line on this older receipt." : NO_MATCH;
  if (!input.file) return out;
  if (parsed.schema === "qv-pki-inventory@1" && Array.isArray(parsed.rows)) {
    const same = sha384Text(input.file.text) === sha384Text(inventoryCanonical(parsed.rows));
    out.rows.file = same ? "Matches" : "Different file";
    out.rows.log = "Not written";
    out.sentence = same && lattice === "Matches" ? "Signature matches. The public log has no line on this older receipt." : NO_MATCH;
    return out;
  }
  const same = input.file.sha384 === parsed.sha384;
  out.rows.file = same ? "Matches" : "Different file";
  out.rows.log = "Not written";
  out.sentence = same && lattice === "Matches" ? "Signature matches. The public log has no line on this older receipt." : NO_MATCH;
  return out;
}
