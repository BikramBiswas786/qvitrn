/**
 * Evidence desk verdict logic (P0 item 1). Pure and browser-safe, so it runs in node tests
 * with a mocked mirror. One verdict per check, with its cause stated.
 *
 * - qv-hub-receipt@2: every signer's ML-DSA-65 signature covers the whole receipt in canonical
 *   form (sha384, job with payloadSha384 and purpose, statement, fileName, signedAt, logs).
 *   The desk requires job.payloadSha384 === receipt.sha384 === hash of the dropped file, then
 *   reads the anchor at the cited sequence: written by a desk account, same payload, same job
 *   intent, and `pk` equal to commitmentOf(rosterDocument(receipt key)).
 * - qv-hub-receipt@1: the signature covers only the job. Never green. The named
 *   log row is read: amber (locked 1.2 line) only when its payload equals the
 *   file hash in the signed job and the writer is a desk account. Otherwise
 *   red, with the "not on the log" headline.
 * - qv-existed@1 / qv-pki-inventory@1: binding kept; the key comes from the receipt itself.
 */
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { sha384 } from "@noble/hashes/sha2.js";
import { bytesToHex, hexToBytes } from "@noble/hashes/utils.js";
import { existedCanonical, inventoryCanonical } from "./desk.mjs";
import { isTrustedTopicWriter, messagePayer } from "../qvitrn/topic-trust.mjs";

export const HUB_SCHEMA_V1 = "qv-hub-receipt@1";
export const HUB_SCHEMA_V2 = "qv-hub-receipt@2";


/**
 * Shapes read from a pasted receipt. Every field is optional: the JSON is untrusted input.
 * @typedef {{ schema?: string, tool?: string, payeeAccountId?: string, computeUnits?: number, rateMicroUsd?: number, purpose?: string, nonce?: string, payloadSha384?: string }} JobLike
 * @typedef {{ role?: string, name?: string, publicKey?: string, signature?: string, receiptSignature?: string, job?: JobLike }} SignerLike
 * @typedef {{ network?: string, topicId?: string, status?: string, sequence?: string, transactionId?: string, detail?: string }} LogLike
 * @typedef {{ schema?: string, desk?: string, fileName?: string, statement?: string, sha384?: string, signedAt?: string, signers?: SignerLike[], logs?: LogLike[], file?: string, claim?: string, at?: string, publicKey?: string, signature?: string, rows?: Array<{ kind: string, item: string, next: string }> }} ReceiptLike
 * @typedef {{ sequence: number, consensus: string, payload: string, intent: string, pk: string, writer: string, trusted: boolean }} AnchorHit
 */

const encoder = new TextEncoder();
const HEX96 = /^[0-9a-f]{96}$/;

/** @param {string} text */
export function sha384Text(text) {
  return bytesToHex(sha384(encoder.encode(text)));
}

/** @param {Uint8Array} bytes */
export function sha384Bytes(bytes) {
  return bytesToHex(sha384(bytes));
}

/** Same field order as canonicalJobJson in src/lib/qvitrn/job.ts. @param {JobLike} job */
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

/** Same as commitmentOf(rosterDocument(publicKey)) in src/lib/qvitrn/anchor.ts. @param {Uint8Array} publicKey */
export function rosterCommitment(publicKey) {
  return sha384Text(`q-vitrn/roster@1\n${sha384Bytes(publicKey)}`);
}

/** Short signer fingerprint, ab12…cd34, of SHA-384(public key). @param {string} publicKeyHex */
export function shortFingerprint(publicKeyHex) {
  try {
    const full = sha384Bytes(hexToBytes(publicKeyHex));
    return `${full.slice(0, 4)}…${full.slice(-4)}`;
  } catch {
    return "unreadable key";
  }
}

/**
 * The exact text every qv-hub-receipt@2 signer signs. Excludes only the receipt signatures.
 * @param {ReceiptLike} receipt
 */
export function hubReceiptV2Canonical(receipt) {
  const body = {
    schema: receipt.schema,
    desk: receipt.desk,
    fileName: receipt.fileName,
    statement: receipt.statement,
    sha384: receipt.sha384,
    signedAt: receipt.signedAt,
    signers: (receipt.signers ?? []).map((signer) => ({
      role: signer.role,
      name: signer.name ?? null,
      publicKey: signer.publicKey,
      signature: signer.signature,
      job: JSON.parse(canonicalJobText(signer.job ?? {})),
    })),
    logs: (receipt.logs ?? []).map((log) => ({
      network: log.network,
      topicId: log.topicId,
      status: log.status,
      sequence: log.sequence ?? null,
      transactionId: log.transactionId ?? null,
      detail: log.detail ?? null,
    })),
  };
  return `${HUB_SCHEMA_V2}\n${JSON.stringify(body)}`;
}

/** Consensus timestamp ("seconds.nanos") as a date in India Standard Time. @param {string} consensus */
export function istDate(consensus) {
  const seconds = Number(String(consensus).split(".")[0]);
  if (!Number.isFinite(seconds) || seconds <= 0) return "an unknown date";
  const text = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(seconds * 1000));
  return `${text} IST`;
}

/**
 * One topic message from the mirror as the fields the Evidence desk compares. Read-only.
 * @param {{ sequence_number?: number, consensus_timestamp?: string, message?: string, payer_account_id?: string, chunk_info?: { initial_transaction_id?: { account_id?: string } } | null } | null | undefined} row
 * @param {Record<string, string | undefined>} [env]
 */
export function hubAnchorFromRow(row, env) {
  if (!row || typeof row.message !== "string" || typeof row.sequence_number !== "number") return null;
  /** @type {Record<string, unknown>} */
  let body;
  try {
    const text = typeof Buffer !== "undefined" ? Buffer.from(row.message, "base64").toString("utf8") : new TextDecoder().decode(Uint8Array.from(atob(row.message), (c) => c.charCodeAt(0)));
    body = JSON.parse(text);
  } catch {
    body = {};
  }
  const writer = messagePayer(row);
  const str = (/** @type {unknown} */ value) => (typeof value === "string" ? value : "");
  return {
    sequence: row.sequence_number,
    consensus: row.consensus_timestamp ?? "",
    tool: str(body.tool),
    circ: str(body.circ),
    payee: str(body.payee),
    gross: typeof body.gross === "number" ? body.gross : 0,
    payload: str(body.payload),
    intent: str(body.intent),
    pk: str(body.pk),
    writer,
    trusted: isTrustedTopicWriter(writer, env),
  };
}

/**
 * Verdict states from the Security UI copy deck (/workspace/qvitrn-editor/research/copy-deck.md §1):
 * 1 green, 3 amber, 6 red, plus the idle prompt. Headlines are the visitor-facing line; `detail`
 * is the one-line cause; `next` is the next-step action.
 */
export const STATES = {
  ready: { tone: "idle", label: "Ready", headline: "Drop the receipt, then the file.", detail: "", next: null },
  pass: {
    tone: "pass",
    label: "Pass",
    headline: "",
    detail: "The signature covers every receipt field, the dropped file matches the signed fingerprint, and the key commitment on the log matches this receipt.",
    next: null,
  },
  v1: {
    tone: "amber",
    label: "Check needed",
    headline: "Older receipt format. The signature covers the file fingerprint inside the job, but not the receipt's own fingerprint, file name, date or log line, so this check can't tie the file to the log. Re-issue it on the current desk.",
    detail: "This is a qv-hub-receipt@1 receipt. The signed bytes are the job only, not the rest of the receipt.",
    next: { kind: "reissue", text: "Re-issue on the current desk" },
  },
  noPk: {
    tone: "amber",
    label: "Check needed",
    headline: "This log record has no anchored key, so this check can't confirm that the key on the receipt is the one that wrote it. Re-issue it on the current desk.",
    detail: "key not anchored, file binding not signed.",
    next: { kind: "reissue", text: "Re-issue on the current desk" },
  },
  pending: {
    tone: "pending",
    label: "Waiting on the log",
    headline: "",
    detail: "The mirror has not returned this sequence. Nothing about the file has failed. Try the check again in a minute.",
    next: { kind: "again", text: "Check again" },
  },
  wrongFile: {
    tone: "fail",
    label: "Did not pass",
    headline: "This is a different file. The fingerprint of the file you dropped does not match the fingerprint on the receipt.",
    detail: "Dropped-file SHA-384 does not equal the receipt fingerprint.",
    next: { kind: "file", text: "Drop the original file" },
  },
  badSignature: {
    tone: "fail",
    label: "Did not pass",
    headline: "The signature on this receipt did not verify. This check can't confirm the file.",
    detail: "An ML-DSA-65 check over the signed bytes failed, or a required signer is missing.",
    next: { kind: "receipt", text: "Drop a different receipt" },
  },
  keyOrWriter: {
    tone: "fail",
    label: "Did not pass",
    headline: "The key on this receipt does not match the key recorded on the log, or the log line was not written by a desk account. This check can't confirm the file.",
    detail: "Either the recomputed pk does not match the log, or the topic writer is not a desk account.",
    next: { kind: "receipt", text: "Drop a different receipt" },
  },
  notOnLog: {
    tone: "fail",
    label: "Did not pass",
    headline: "This receipt is not on the public test log. The signature may be valid, but this check found no sequence for it.",
    detail: "No anchored sequence, or the cited sequence is not on the topic.",
    next: { kind: "reissue", text: "Re-issue on the current desk" },
  },
  notReceipt: {
    tone: "fail",
    label: "Did not pass",
    headline: "That text is not a receipt this desk can read.",
    detail: "The JSON did not parse, or it is not a hub receipt, an existence proof, or a PKI inventory.",
    next: { kind: "receipt", text: "Paste a receipt" },
  },
  disagree: {
    tone: "fail",
    label: "Did not pass",
    headline: "This receipt does not agree with itself. The signed fingerprint, the receipt fingerprint, and the file you dropped are not the same value.",
    detail: "job.payloadSha384, receipt.sha384, and the dropped-file SHA-384 are not all equal.",
    next: { kind: "reissue", text: "Re-issue on the current desk" },
  },
  legacy: {
    tone: "amber",
    label: "Check needed",
    headline: "Signature matches. The public log has no line on this older receipt.",
    detail: "The key comes from the receipt itself and proves no identity.",
    next: null,
  },
};

export const COPY = {
  /** @param {string} fp @param {string} seq @param {string} date */
  pass: (fp, seq, date) =>
    `This file matches the fingerprint signed by key ${fp} and recorded at sequence ${seq} on the test network on ${date}. It doesn't confirm who holds that key, and it isn't legal evidence.`,
  /** @param {string} seq */
  pending: (seq) => `The signature matches. The public test log has not shown sequence ${seq} yet.`,
  dropFile: "Signature checked. Drop the same file.",
  legacyWarning: "The key comes from the receipt itself and proves no identity.",
  testnetLabel: "Testnet record, not evidence",
};

/**
 * @typedef {"idle" | "pass" | "amber" | "fail" | "pending"} Tone
 * @typedef {{ signature: string, file: string, log: string }} Rows
 * @typedef {{ kind: "reissue" | "again" | "file" | "receipt", text: string } | null} Next
 * @typedef {{ format: string, fileSha384: string, payloadSha384: string, keyFingerprints: string[], ledgerPk: string, topic: string, sequence: string, consensus: string, writer: string }} Proof
 * @typedef {{ tone: Tone, label: string, cause: string, sentence: string, detail: string, next: Next, rows: Rows, fingerprints: string[], warning: string, needFile: boolean, proof: Proof | null }} Verdict
 * @typedef {{ verify?: (signatureHex: string, message: Uint8Array, publicKeyHex: string) => boolean, jobBytes?: (job: JobLike) => Uint8Array, pkCommitment?: (publicKey: Uint8Array) => string }} Deps
 * @typedef {(query: { digest: string, sequence: string }) => Promise<{ ok: boolean, hits?: AnchorHit[], detail?: string }>} Lookup
 */

/**
 * @param {keyof typeof STATES} state
 * @param {{ cause: string, sentence?: string, detail?: string, rows?: Rows, fingerprints?: string[], warning?: string, needFile?: boolean, proof?: Proof | null }} fields
 * @returns {Verdict}
 */
function verdict(state, fields) {
  const s = STATES[state];
  return {
    tone: /** @type {Tone} */ (s.tone),
    label: s.label,
    sentence: fields.sentence ?? s.headline,
    detail: fields.detail ?? s.detail,
    next: /** @type {Next} */ (s.next),
    rows: fields.rows ?? { signature: "Not checked", file: "Not checked", log: "Not checked" },
    fingerprints: fields.fingerprints ?? [],
    warning: fields.warning ?? "",
    needFile: fields.needFile ?? false,
    proof: fields.proof ?? null,
    cause: fields.cause,
  };
}

/** @param {unknown} value @returns {value is ReceiptLike & { signers: SignerLike[], logs: LogLike[], sha384: string }} */
function isHubShape(value) {
  if (!value || typeof value !== "object") return false;
  const row = /** @type {ReceiptLike} */ (value);
  return (
    (row.schema === HUB_SCHEMA_V1 || row.schema === HUB_SCHEMA_V2) &&
    Array.isArray(row.signers) &&
    Array.isArray(row.logs) &&
    typeof row.sha384 === "string"
  );
}

/**
 * @param {{ raw: string, file?: { sha384: string, text: string } | null, lookup?: Lookup, deps?: Deps }} input
 * @returns {Promise<Verdict>}
 */
export async function evaluateEvidence(input) {
  const verify = input.deps?.verify ?? verifyHex;
  const jobBytes = input.deps?.jobBytes ?? ((/** @type {JobLike} */ job) => encoder.encode(canonicalJobText(job)));
  const pkCommitment = input.deps?.pkCommitment ?? rosterCommitment;
  if (!input.raw.trim()) return verdict("ready", { cause: "idle" });
  /** @type {unknown} */
  let parsed;
  try {
    parsed = JSON.parse(input.raw);
  } catch {
    return verdict("notReceipt", { cause: "not-a-receipt" });
  }
  if (isHubShape(parsed)) return evaluateHub(parsed, input, { verify, jobBytes, pkCommitment });
  const legacy = parsed && typeof parsed === "object" ? /** @type {ReceiptLike} */ (parsed) : null;
  if (!legacy || !legacy.publicKey || !legacy.signature) {
    return verdict("notReceipt", { cause: "no-key", detail: "This file has no public key or signature." });
  }
  return evaluateLegacy(legacy, input, verify);
}

/**
 * @param {ReceiptLike & { signers: SignerLike[], logs: LogLike[], sha384: string }} receipt
 * @param {{ file?: { sha384: string, text: string } | null, lookup?: Lookup }} input
 * @param {{ verify: NonNullable<Deps["verify"]>, jobBytes: NonNullable<Deps["jobBytes"]>, pkCommitment: NonNullable<Deps["pkCommitment"]> }} deps
 * @returns {Promise<Verdict>}
 */
async function evaluateHub(receipt, input, deps) {
  const v2 = receipt.schema === HUB_SCHEMA_V2;
  const signers = receipt.signers;
  const fingerprints = signers.map((signer) => shortFingerprint(String(signer.publicKey ?? "")));
  /** @type {Proof} */
  const proof = {
    format: String(receipt.schema),
    fileSha384: input.file?.sha384 ?? "",
    payloadSha384: signers.map((signer) => String(signer.job?.payloadSha384 ?? "absent")).join(", "),
    keyFingerprints: signers.map((signer) => {
      try {
        return sha384Bytes(hexToBytes(String(signer.publicKey)));
      } catch {
        return "unreadable";
      }
    }),
    ledgerPk: "",
    topic: String(receipt.logs[0]?.topicId ?? ""),
    sequence: receipt.logs.map((log) => log?.sequence).filter(Boolean).join(", "),
    consensus: "",
    writer: "",
  };
  const base = { fingerprints, proof };
  const canonical = v2 ? encoder.encode(hubReceiptV2Canonical(receipt)) : null;
  const signed = signers.length > 0 && signers.every((signer) => {
    try {
      if (!signer.job || !deps.verify(String(signer.signature), deps.jobBytes(signer.job), String(signer.publicKey))) return false;
      if (canonical && !deps.verify(String(signer.receiptSignature ?? ""), canonical, String(signer.publicKey))) return false;
      return true;
    } catch {
      return false;
    }
  });
  if (!signed) {
    return verdict("badSignature", { ...base, cause: "bad-signature", rows: { signature: "Refused", file: "Not checked", log: "Not checked" } });
  }
  const distinct = new Set(signers.map((signer) => signer.publicKey)).size;
  if (receipt.desk === "room" && (distinct < 2 || signers.length < 2)) {
    return verdict("badSignature", { ...base, cause: "not-enough-signers", rows: { signature: "Signer missing", file: "Not checked", log: "Not checked" } });
  }
  if (!signers.every((signer) => signer.job?.payloadSha384 === receipt.sha384)) {
    return verdict("disagree", { ...base, cause: "signed-hash-mismatch", rows: { signature: "Matches the job only", file: "Signed job is for a different file", log: "Not checked" } });
  }
  if (!input.file) {
    return verdict("ready", { ...base, cause: "awaiting-file", sentence: COPY.dropFile, detail: "", needFile: true, rows: { signature: "Matches", file: "Not checked", log: "Not checked" } });
  }
  if (input.file.sha384 !== receipt.sha384) {
    return verdict("wrongFile", { ...base, cause: "file-mismatch", needFile: true, rows: { signature: "Matches", file: "Different file", log: "Not checked" } });
  }
  const matched = { ...base, needFile: true };
  const v1Rows = { signature: "Valid (older format)", file: "Not confirmed", log: "Not checked" };
  if (!v2) {
    const jobHash = String(signers[0]?.job?.payloadSha384 ?? receipt.sha384);
    const sequences = receipt.logs.map((log) => (log && log.status === "anchored" && log.sequence ? String(log.sequence) : ""));
    if (sequences.some((seq) => !seq)) {
      return verdict("notOnLog", { ...matched, cause: "not-written", detail: "This receipt has no anchored sequence. It was signed, but nothing was written to the topic.", rows: { ...v1Rows, log: "Not written" } });
    }
    for (const seq of sequences) {
      /** @type {{ ok: boolean, hits?: AnchorHit[], detail?: string }} */
      let found;
      try {
        found = input.lookup ? await input.lookup({ digest: jobHash, sequence: seq }) : { ok: false };
      } catch {
        found = { ok: false };
      }
      if (!found || !found.ok) {
        return verdict("pending", { ...matched, cause: "mirror-error", sentence: COPY.pending(seq), detail: "The mirror did not answer. Nothing about the file has failed. Try the check again in a minute.", rows: { ...v1Rows, log: "Not shown yet" } });
      }
      const hit = (found.hits ?? []).find((row) => row.sequence === Number(seq));
      if (!hit) {
        return verdict("notOnLog", { ...matched, cause: "not-shown", detail: `The public test log has no sequence ${seq}.`, rows: { ...v1Rows, log: "Not written" } });
      }
      proof.ledgerPk = hit.pk || "not present on this record";
      proof.consensus = hit.consensus ? istDate(hit.consensus) : "";
      proof.writer = hit.trusted ? `desk account (${hit.writer})` : `not a desk account (${hit.writer || "unknown"})`;
      if (!hit.trusted || hit.payload !== jobHash) {
        return verdict("notOnLog", {
          ...matched,
          cause: hit.trusted ? "log-mismatch" : "untrusted-writer",
          detail: hit.trusted ? `Sequence ${seq} records a different file fingerprint.` : `Sequence ${seq} was written by ${hit.writer || "an unknown account"}, not a Q-VITRN desk account.`,
          rows: { ...v1Rows, log: "Log row doesn't match this receipt" },
        });
      }
    }
    return verdict("v1", { ...matched, cause: "v1-unbound", rows: v1Rows });
  }
  if (receipt.logs.length !== signers.length) {
    return verdict("notReceipt", { ...matched, cause: "malformed", detail: "The receipt's signers and log lines don't line up.", rows: { signature: "Matches", file: "Matches", log: "Not checked" } });
  }
  const sequences = receipt.logs.map((log) => (log && log.status === "anchored" && log.sequence ? String(log.sequence) : ""));
  if (sequences.some((seq) => !seq)) {
    return verdict("notOnLog", { ...matched, cause: "not-written", detail: "This receipt has no anchored sequence. It was signed, but nothing was written to the topic.", rows: { signature: "Matches", file: "Matches", log: "Not written" } });
  }
  const dates = [];
  for (let index = 0; index < signers.length; index += 1) {
    const seq = sequences[index];
    const signer = signers[index];
    /** @type {{ ok: boolean, hits?: AnchorHit[], detail?: string }} */
    let found;
    try {
      found = input.lookup ? await input.lookup({ digest: receipt.sha384, sequence: seq }) : { ok: false };
    } catch {
      found = { ok: false };
    }
    const waiting = { signature: "Matches", file: "Matches", log: "Not shown yet" };
    if (!found || !found.ok) {
      return verdict("pending", { ...matched, cause: "mirror-error", sentence: COPY.pending(seq), detail: "The mirror did not answer. Nothing about the file has failed. Try the check again in a minute.", rows: waiting });
    }
    const hit = (found.hits ?? []).find((row) => row.sequence === Number(seq));
    if (!hit) {
      return verdict("pending", { ...matched, cause: "not-shown", sentence: COPY.pending(seq), rows: waiting });
    }
    proof.ledgerPk = hit.pk || "not present on this record";
    proof.consensus = hit.consensus ? istDate(hit.consensus) : "";
    proof.writer = hit.trusted ? `desk account (${hit.writer})` : `not a desk account (${hit.writer || "unknown"})`;
    if (!hit.trusted) {
      return verdict("keyOrWriter", { ...matched, cause: "untrusted-writer", detail: `Sequence ${seq} was written by ${hit.writer || "an unknown account"}, not a Q-VITRN desk account.`, rows: { signature: "Matches", file: "Matches", log: "Not a desk account" } });
    }
    if (hit.payload !== receipt.sha384) {
      return verdict("notOnLog", { ...matched, cause: "log-mismatch", detail: `Sequence ${seq} records a different file fingerprint.`, rows: { signature: "Matches", file: "Matches", log: `Different hash at sequence ${seq}` } });
    }
    if (hit.intent && hit.intent !== sha384Bytes(deps.jobBytes(signer.job ?? {}))) {
      return verdict("notOnLog", { ...matched, cause: "intent-mismatch", detail: `Sequence ${seq} records a different signed job.`, rows: { signature: "Matches", file: "Matches", log: `Different job at sequence ${seq}` } });
    }
    if (!hit.pk || !HEX96.test(hit.pk)) {
      return verdict("noPk", { ...matched, cause: "anchor-no-pk", rows: { signature: "Matches", file: "Matches", log: "Key not anchored" } });
    }
    let commitment = "";
    try {
      commitment = deps.pkCommitment(hexToBytes(String(signer.publicKey)));
    } catch {
      commitment = "";
    }
    if (commitment !== hit.pk) {
      return verdict("keyOrWriter", { ...matched, cause: "key-mismatch", detail: `The key in this receipt isn't the key recorded at sequence ${seq}.`, rows: { signature: "Matches", file: "Matches", log: "Different key" } });
    }
    dates.push(istDate(hit.consensus));
  }
  return verdict("pass", {
    ...matched,
    cause: "bound",
    sentence: COPY.pass(fingerprints.join(" and "), sequences.join(" and "), [...new Set(dates)].join(" and ")),
    rows: { signature: "Matches", file: "Matches", log: sequences.map((seq) => `Sequence ${seq}`).join(", ") },
  });
}

/**
 * @param {ReceiptLike} receipt
 * @param {{ file?: { sha384: string, text: string } | null }} input
 * @param {NonNullable<Deps["verify"]>} verify
 * @returns {Verdict}
 */
function evaluateLegacy(receipt, input, verify) {
  let message = "";
  if (receipt.schema === "qv-existed@1" && receipt.file && receipt.sha384 && receipt.claim && receipt.at) {
    message = existedCanonical({ fileName: receipt.file, sha384: receipt.sha384, claim: receipt.claim, at: receipt.at });
  } else if (receipt.schema === "qv-pki-inventory@1" && Array.isArray(receipt.rows)) {
    message = inventoryCanonical(receipt.rows);
  }
  if (!message) {
    return verdict("notReceipt", { cause: "unknown-format", detail: "This receipt is not a hub receipt, an existence proof, or a PKI inventory." });
  }
  let keyFingerprint = "unreadable";
  try {
    keyFingerprint = sha384Bytes(hexToBytes(String(receipt.publicKey)));
  } catch {
    keyFingerprint = "unreadable";
  }
  /** @type {Proof} */
  const proof = { format: String(receipt.schema), fileSha384: input.file?.sha384 ?? "", payloadSha384: "absent", keyFingerprints: [keyFingerprint], ledgerPk: "not present on this record", topic: "", sequence: "", consensus: "", writer: "" };
  const base = { fingerprints: [shortFingerprint(String(receipt.publicKey))], warning: COPY.legacyWarning, proof };
  const cause = receipt.schema === "qv-existed@1" ? "legacy-existed" : "legacy-inventory";
  const ok = verify(String(receipt.signature), encoder.encode(message), String(receipt.publicKey));
  if (!ok) {
    return verdict("badSignature", { ...base, cause: "bad-signature", rows: { signature: "Refused", file: "Not checked", log: "Not written" } });
  }
  const hasFile = cause === "legacy-inventory" || Boolean(receipt.sha384);
  if (!input.file) {
    return verdict("ready", { ...base, cause: "awaiting-file", sentence: COPY.dropFile, detail: "", needFile: hasFile, rows: { signature: "Matches", file: hasFile ? "Not checked" : "No file hash", log: "Not written" } });
  }
  const same =
    cause === "legacy-inventory"
      ? sha384Text(input.file.text) === sha384Text(inventoryCanonical(receipt.rows))
      : input.file.sha384 === receipt.sha384;
  if (!same) {
    return verdict("wrongFile", { ...base, cause: "file-mismatch", needFile: true, rows: { signature: "Matches", file: "Different file", log: "Not written" } });
  }
  return verdict("legacy", { ...base, cause, needFile: true, rows: { signature: "Matches", file: "Matches", log: "Not written" } });
}
