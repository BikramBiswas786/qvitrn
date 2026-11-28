/** Input caps for the hub desks. Pure and browser-safe: the pages and the server function both import it. */

export const HUB_CAPS = Object.freeze({
  /** The signed job purpose is cut to 160 characters, so the claim box stops there too. */
  claimChars: 160,
  /** Room names and key-holder names. */
  nameChars: 60,
  /** Key holders on desk 2. */
  holders: 8,
  /** The whole file is read into memory and hashed in the browser. */
  fileBytes: 50 * 1024 * 1024,
  /** Hex length cap for a public key or signature (an ML-DSA-65 key is 3,904 hex characters). */
  hexChars: 8192,
  payerHexChars: 1024,
  /** Serialized job size. A real hub job is under 500 characters. */
  jsonChars: 2000,
});

/**
 * Trim and cut to a length. Never throws.
 * @param {unknown} value
 * @param {number} max
 */
export function capText(value, max) {
  return String(value ?? "").trim().slice(0, max);
}

/**
 * Visible counter, e.g. "120 of 160".
 * @param {number} length
 * @param {number} max
 */
export function capCount(length, max) {
  return `${Number(length) || 0} of ${max}`;
}

/** @param {number} size */
export function fileTooLarge(size) {
  return Number.isFinite(size) && size > HUB_CAPS.fileBytes;
}

export const FILE_TOO_LARGE = `That file is over ${HUB_CAPS.fileBytes / (1024 * 1024)} MB. This page hashes the whole file in your browser, so it refuses larger ones.`;

/**
 * @param {unknown} data
 * @returns {string | null} an error, or null when the envelope is within bounds
 */
export function checkEnvelope(data) {
  if (!data || typeof data !== "object") return "Missing envelope.";
  const { publicKeyHex, signatureHex, payerSignatureHex, job } = /** @type {Record<string, unknown>} */ (data);
  if (typeof publicKeyHex === "string" && publicKeyHex.length > HUB_CAPS.hexChars) return "The public key is too long.";
  if (typeof signatureHex === "string" && signatureHex.length > HUB_CAPS.hexChars) return "The signature is too long.";
  if (typeof payerSignatureHex === "string" && payerSignatureHex.length > HUB_CAPS.payerHexChars) return "The payment signature is too long.";
  try {
    if (JSON.stringify(job ?? null).length > HUB_CAPS.jsonChars) return "The job is too long.";
  } catch {
    return "The job is not readable.";
  }
  return null;
}

