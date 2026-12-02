/**
 * Track A. Pretzel is a research candidate. This file records published facts.
 * It does not verify a Pretzel signature. It does not claim a Compact benchmark.
 * Sources checked 2026-12-02:
 * - https://eprint.iacr.org/2026/2970 (received 2026-11-21, revised 2026-11-23)
 * - https://github.com/a16z/pretzel (research code, not audited, Apache-2.0 or MIT)
 */

export const PRETZEL = {
  profile: "qvitrn-token-pretzel-1",
  status: "not-implemented",
  paper: "https://eprint.iacr.org/2026/2970",
  code: "https://github.com/a16z/pretzel",
  authors: ["Alberto Centelles Hidalgo", "Justin Thaler", "Markos Georghiades"],
  assumptions: ["Module-LWE", "Module-SIS"],
  proofModel: "quantum random oracle model",
  selfTargetAssumption: false,
  audited: false,
  standardized: false,
  equalToMlDsa: false,
  parameterSets: {
    "Pretzel-(3,3)": { signatureBytes: 1160, publicKeyBytes: 1326, claimedCategory: 2 },
    "Pretzel-(4,4)": { signatureBytes: 1361, publicKeyBytes: 1742, claimedCategory: 3 },
    "Pretzel-(5,5)": { signatureBytes: 1908, publicKeyBytes: 2158, claimedCategory: 5 },
  },
  firstCandidate: "Pretzel-(4,4)",
  mlDsa65: { signatureBytes: 3309, publicKeyBytes: 1952 },
  compact: {
    constraints: null,
    proverMemory: null,
    provingTime: null,
    proofSize: null,
    verifierCost: null,
    measured: false,
  },
};

/** A Pretzel signature is not accepted here. There is no verifier in this repository. */
export function verifyPretzel() {
  return { ok: false, reason: "not-implemented", enforcement: "none" };
}

export function hybridPretzel() {
  return {
    "valid Pretzel + valid Ed25519": "not-tested",
    "invalid Pretzel + valid Ed25519": "not-tested",
    "valid Pretzel + invalid Ed25519": "not-tested",
    enforcement: "none",
    note: "No Pretzel verifier is linked. These rows are not results.",
  };
}
