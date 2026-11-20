// @ts-nocheck
/**
 * One receipt carries exactly one profile. Algorithms are a fixed table.
 * Midnight epoch keeps ML-DSA-65 + SLH-DSA-SHA2-128s because that is what
 * src/lib/midnight/epoch.mjs already signs. Category 5 is a different profile
 * used by Action Guard and the New seal model. They are never mixed.
 *
 * Library: @noble/post-quantum 0.7.1 and @noble/hashes 2.x.
 * Audit status of that library, as recorded here: unknown. No report is linked
 * from this repository. Do not describe it as audited.
 */

export const LIBRARY = {
  name: "@noble/post-quantum",
  version: "0.7.1",
  hashes: "@noble/hashes",
  audit: "unknown",
  auditNote: "No independent audit of @noble/post-quantum@0.7.1 is recorded in this repository.",
};

export const CONTEXT = "qvitrn-receipt@1";
export const SIGNING_LABEL = "Q-VITRN-RECEIPT-v1";
export const CLOCK_SKEW_SECONDS = 300;

/** @typedef {{ id: string, noble: "ml_dsa65" | "ml_dsa87" | "slh_dsa_sha2_128s" | "slh_dsa_sha2_256f", family: "ml-dsa" | "slh-dsa" }} Alg */

/** @type {Record<string, { reason: string, algorithms: Alg[] }>} */
export const PROFILES = {
  "qvitrn-midnight-epoch@1": {
    reason: "Matches the Midnight epoch already cut in the browser: ML-DSA-65 and SLH-DSA-SHA2-128s. FIPS 204 and FIPS 205. Not a claim that the chain checks them.",
    algorithms: [
      { id: "ML-DSA-65", noble: "ml_dsa65", family: "ml-dsa" },
      { id: "SLH-DSA-SHA2-128s", noble: "slh_dsa_sha2_128s", family: "slh-dsa" },
    ],
  },
  "qvitrn-classic@1": {
    reason: "Classic seal model. One ML-DSA-65 signature. No second family in this profile.",
    algorithms: [{ id: "ML-DSA-65", noble: "ml_dsa65", family: "ml-dsa" }],
  },
  "qvitrn-category5@1": {
    reason: "New model and Action Guard. ML-DSA-87 and SLH-DSA-SHA2-256f, both NIST category 5. Not mixed with the epoch profile.",
    algorithms: [
      { id: "ML-DSA-87", noble: "ml_dsa87", family: "ml-dsa" },
      { id: "SLH-DSA-SHA2-256f", noble: "slh_dsa_sha2_256f", family: "slh-dsa" },
    ],
  },
};

export const KINDS = ["statement", "file", "ai-approval", "key-rotation"];

export const TOP_FIELDS = ["version", "profile", "kind", "message", "subject", "notBefore", "notAfter", "statement", "signatures"];

/** @type {Record<string, string[]>} */
export const SUBJECT_FIELDS = {
  statement: ["text"],
  file: ["digest", "bindName", "bindMedia", "name", "mediaType"],
  "ai-approval": ["promptDigest", "modelId", "outputDigest"],
  "key-rotation": ["oldKeyId", "algorithm", "newPublicKey", "note"],
};

/** @param {unknown} name */
export function profileOf(name) {
  if (typeof name !== "string" || !Object.prototype.hasOwnProperty.call(PROFILES, name)) return null;
  return PROFILES[name];
}
