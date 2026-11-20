// @ts-nocheck
/**
 * qvitrn-receipt@1. Pure library. No React, wallet, chain, or network.
 * A passing check means the supplied public keys signed these bytes.
 * It does not prove identity, truth, model provenance, or chain consensus.
 */
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, concatBytes, hexToBytes, utf8ToBytes } from "@noble/hashes/utils.js";
import { ml_dsa65, ml_dsa87 } from "@noble/post-quantum/ml-dsa.js";
import { slh_dsa_sha2_128s, slh_dsa_sha2_256f } from "@noble/post-quantum/slh-dsa.js";
import { ReceiptError, canonicalize, strictParse } from "./jcs.mjs";
import { CLOCK_SKEW_SECONDS, CONTEXT, KINDS, LIBRARY, PROFILES, SIGNING_LABEL, SUBJECT_FIELDS, TOP_FIELDS, profileOf } from "./profiles.mjs";

const SIGNERS = { ml_dsa65, ml_dsa87, slh_dsa_sha2_128s, slh_dsa_sha2_256f };
const te = new TextEncoder();
const CONTEXT_BYTES = te.encode(CONTEXT);

export { LIBRARY, PROFILES, CLOCK_SKEW_SECONDS, ReceiptError };

function platformCrypto() {
  return globalThis.crypto;
}

let readCrypto = platformCrypto;

/** Test seam. Production signing calls crypto.getRandomValues and nothing else. */
export function useCryptoReaderForTest(reader) {
  readCrypto = reader ?? platformCrypto;
}

/** @param {number} n */
export function csprng(n) {
  const cryptoApi = readCrypto();
  if (!cryptoApi || typeof cryptoApi.getRandomValues !== "function") {
    throw new ReceiptError("csprng", "CSPRNG unavailable. Signing refused. There is no Math.random fallback.");
  }
  const out = new Uint8Array(n);
  cryptoApi.getRandomValues(out);
  return out;
}

/** @param {string} algorithm @param {Uint8Array} publicKey */
export function keyIdOf(algorithm, publicKey) {
  return bytesToHex(sha256(concatBytes(utf8ToBytes(algorithm), new Uint8Array([0]), publicKey)));
}

/** @param {unknown} body */
export function statementOf(body) {
  return bytesToHex(sha256(utf8ToBytes(canonicalize(body))));
}

/** @param {Record<string, unknown>} signed */
export function signingBytes(signed) {
  return concatBytes(utf8ToBytes(`${SIGNING_LABEL}\n`), utf8ToBytes(canonicalize(signed)));
}

function b64(bytes) {
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text);
}

function unb64(text) {
  if (typeof text !== "string" || !/^[A-Za-z0-9+/]+={0,2}$/.test(text)) {
    throw new ReceiptError("encoding", "A key or signature is not base64.");
  }
  const raw = atob(text);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

function isHex64(value) {
  return typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
}

/** @param {unknown} value @param {string} kind */
function checkSubject(value, kind) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new ReceiptError("schema", "subject must be an object.");
  }
  const allow = new Set(SUBJECT_FIELDS[kind]);
  for (const key of Object.keys(value)) {
    if (!allow.has(key)) throw new ReceiptError("unknown-field", `Unknown subject field "${key}".`);
  }
  const subject = /** @type {Record<string, unknown>} */ (value);
  if (kind === "file") {
    if (!isHex64(subject.digest)) throw new ReceiptError("digest", "A file digest must be 32 bytes of hex.");
    if (typeof subject.bindName !== "boolean" || typeof subject.bindMedia !== "boolean") {
      throw new ReceiptError("schema", "bindName and bindMedia must be booleans.");
    }
  }
  if (kind === "ai-approval") {
    if (!isHex64(subject.promptDigest) || !isHex64(subject.outputDigest)) {
      throw new ReceiptError("digest", "AI approval binds the prompt digest and the output digest.");
    }
    if (typeof subject.modelId !== "string" || subject.modelId.length === 0) {
      throw new ReceiptError("schema", "modelId is required and is not a provenance proof.");
    }
  }
  return subject;
}

/** @param {Record<string, unknown>} doc */
function bodyOf(doc) {
  return {
    version: doc.version,
    profile: doc.profile,
    kind: doc.kind,
    message: doc.message,
    subject: doc.subject,
    notBefore: doc.notBefore,
    notAfter: doc.notAfter,
  };
}

/**
 * @param {{ profile: string, kind: string, message: string, subject: Record<string, unknown>, notBefore?: number | null, notAfter?: number | null }} input
 */
export function createReceipt(input) {
  const profile = profileOf(input.profile);
  if (!profile) throw new ReceiptError("profile", "Unknown profile.");
  if (!KINDS.includes(input.kind)) throw new ReceiptError("kind", "Unknown receipt kind.");
  if (typeof input.message !== "string") throw new ReceiptError("schema", "message must be a string.");
  const subject = checkSubject(input.subject, input.kind);
  const notBefore = input.notBefore ?? null;
  const notAfter = input.notAfter ?? null;
  if (notBefore !== null && !Number.isInteger(notBefore)) throw new ReceiptError("time", "notBefore must be an integer or null.");
  if (notAfter !== null && !Number.isInteger(notAfter)) throw new ReceiptError("time", "notAfter must be an integer or null.");
  const body = { version: "qvitrn-receipt@1", profile: input.profile, kind: input.kind, message: input.message, subject, notBefore, notAfter };
  const statement = statementOf(body);
  const signed = { ...body, statement };
  const message = signingBytes(signed);
  const signatures = profile.algorithms.map((alg) => {
    const engine = SIGNERS[alg.noble];
    const seedLen = engine.lengths?.seed;
    if (!seedLen) throw new ReceiptError("csprng", "The signer did not publish a seed length.");
    const keys = engine.keygen(csprng(seedLen));
    const signature = engine.sign(message, keys.secretKey, { context: CONTEXT_BYTES, extraEntropy: false });
    const publicKey = keys.publicKey;
    return {
      algorithm: alg.id,
      publicKey: b64(publicKey),
      signature: b64(signature),
      keyId: keyIdOf(alg.id, publicKey),
    };
  });
  return { ...signed, signatures };
}

/**
 * @param {string | unknown} input
 * @param {{ now?: number, skewSeconds?: number }} [opts]
 */
export function verifyReceipt(input, opts = {}) {
  /** @type {string[]} */
  const failures = [];
  const statuses = {
    structure: "fail",
    digest: "fail",
    signatures: /** @type {Record<string, string>} */ ({}),
    identity: "unknown",
    aiProvenance: "not-established",
    chainAnchor: "not-present",
    expiry: "not-set",
  };

  let doc;
  try {
    doc = typeof input === "string" ? strictParse(input) : input;
    if (doc === null || typeof doc !== "object" || Array.isArray(doc)) throw new ReceiptError("schema", "The receipt must be an object.");
  } catch (error) {
    const code = error instanceof ReceiptError ? error.code : "json";
    const detail = error instanceof Error ? error.message : "Unreadable receipt.";
    return fail(statuses, failures, code, detail);
  }

  const record = /** @type {Record<string, unknown>} */ (doc);
  for (const key of Object.keys(record)) {
    if (!TOP_FIELDS.includes(key)) failures.push(`unknown-field: ${key}`);
  }
  if (record.version !== "qvitrn-receipt@1") failures.push("schema: version must be qvitrn-receipt@1");
  const profile = profileOf(record.profile);
  if (!profile) failures.push("profile: unknown profile");
  if (typeof record.kind !== "string" || !KINDS.includes(record.kind)) failures.push("kind: unknown kind");
  if (typeof record.message !== "string") failures.push("schema: message must be a string");
  if (record.notBefore !== null && !Number.isInteger(record.notBefore)) failures.push("time: notBefore");
  if (record.notAfter !== null && !Number.isInteger(record.notAfter)) failures.push("time: notAfter");

  let subject = null;
  if (typeof record.kind === "string" && KINDS.includes(record.kind)) {
    try {
      subject = checkSubject(record.subject, record.kind);
    } catch (error) {
      failures.push(`${error instanceof ReceiptError ? error.code : "schema"}: ${error instanceof Error ? error.message : "subject"}`);
    }
  }

  if (!Array.isArray(record.signatures)) failures.push("schema: signatures must be an array");

  if (failures.length === 0 && profile && subject) {
    statuses.structure = "pass";
    const body = bodyOf({ ...record, subject });
    let statement = "";
    try {
      statement = statementOf(body);
    } catch (error) {
      failures.push(`canonical: ${error instanceof Error ? error.message : "canonicalization failed"}`);
    }
    if (record.statement !== statement) failures.push("digest: statement does not match the canonical body");
    else statuses.digest = "pass";

    const signed = { ...body, statement: record.statement };
    let message = new Uint8Array();
    try {
      message = signingBytes(signed);
    } catch (error) {
      failures.push(`canonical: ${error instanceof Error ? error.message : "signing bytes"}`);
    }

    const seen = new Set();
    const byAlg = new Map();
    for (const item of /** @type {unknown[]} */ (record.signatures)) {
      if (item === null || typeof item !== "object") {
        failures.push("schema: a signature entry is not an object");
        continue;
      }
      const sig = /** @type {Record<string, unknown>} */ (item);
      const algorithm = sig.algorithm;
      if (typeof algorithm !== "string") {
        failures.push("schema: signature algorithm missing");
        continue;
      }
      if (seen.has(algorithm)) failures.push(`duplicate-signature: ${algorithm}`);
      seen.add(algorithm);
      byAlg.set(algorithm, sig);
    }

    for (const alg of profile.algorithms) {
      const sig = byAlg.get(alg.id);
      if (!sig) {
        failures.push(`missing-signature: ${alg.id}`);
        statuses.signatures[alg.id] = "missing";
        continue;
      }
      try {
        const publicKey = unb64(String(sig.publicKey));
        const signature = unb64(String(sig.signature));
        const expectedId = keyIdOf(alg.id, publicKey);
        if (sig.keyId !== expectedId) failures.push(`key-id: ${alg.id} does not match the public key`);
        const engine = SIGNERS[alg.noble];
        const ok = engine.verify(signature, message, publicKey, { context: CONTEXT_BYTES }) === true;
        statuses.signatures[alg.id] = ok ? "pass" : "fail";
        if (!ok) failures.push(`signature: ${alg.id} did not verify`);
      } catch (error) {
        statuses.signatures[alg.id] = "fail";
        failures.push(`signature: ${alg.id} ${error instanceof Error ? error.message : "rejected"}`);
      }
    }
    for (const algorithm of seen) {
      if (!profile.algorithms.some((alg) => alg.id === algorithm)) failures.push(`profile: ${algorithm} is not in ${String(record.profile)}`);
    }

    const now = Number.isInteger(opts.now) ? /** @type {number} */ (opts.now) : Math.floor(Date.now() / 1000);
    const skew = Number.isInteger(opts.skewSeconds) ? /** @type {number} */ (opts.skewSeconds) : CLOCK_SKEW_SECONDS;
    const notBefore = /** @type {number | null} */ (record.notBefore);
    const notAfter = /** @type {number | null} */ (record.notAfter);
    if (notBefore === null && notAfter === null) statuses.expiry = "not-set";
    else if (notBefore !== null && now + skew < notBefore) {
      statuses.expiry = "not-yet-valid";
      failures.push("time: not yet valid");
    } else if (notAfter !== null && now - skew > notAfter) {
      statuses.expiry = "expired";
      failures.push("time: expired");
    } else statuses.expiry = "valid";

    if (record.kind === "ai-approval") statuses.aiProvenance = "not-established";
  }

  const ok = failures.length === 0 && statuses.structure === "pass" && statuses.digest === "pass" && Object.values(statuses.signatures).every((item) => item === "pass");
  return {
    ok,
    verdict: ok ? "PASS" : "FAIL",
    failures,
    statuses,
    identity: "unknown",
    note: "A pass means these public keys signed these bytes. It does not prove who holds the keys, that the statement is true, or that a chain recorded it.",
  };
}

function fail(statuses, failures, code, detail) {
  failures.push(`${code}: ${detail}`);
  return { ok: false, verdict: "FAIL", failures, statuses, identity: "unknown", note: "FAIL. A missing or unreadable receipt is not a partial pass." };
}

/** @param {Uint8Array} bytes */
export function fileDigest(bytes) {
  return bytesToHex(sha256(bytes));
}

export function hexToPublic(hex) {
  return hexToBytes(hex);
}
