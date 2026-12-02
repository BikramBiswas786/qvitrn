/**
 * Track A. Pretzel is a research candidate. This file records published facts.
 * It does not verify a Pretzel signature. It does not claim a Compact benchmark.
 * Sources checked 2026-12-02:
 * - https://eprint.iacr.org/2026/2970 (received 2026-11-21, revised 2026-11-23)
 * - https://github.com/a16z/pretzel (research code, not audited, Apache-2.0 or MIT)
 */

export const PRETZEL = {
  profile: "qvitrn-token-pretzel-1",
  status: "compact-ed25519-only",
  nativeBackend: "aarch64-apple-darwin",
  nativeBackendOnThisHost: false,
  assetClasses: ["fungible", "nft", "sft", "data"],
  compactContract: "contracts/qvitrn-pretzel.compact",
  compactCircuits: ["registerPretzel", "spendPretzel"],
  compactVerifies: "Ed25519",
  compactDoesNotVerify: "Pretzel-(4,4)",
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
    registerProverBytes: 289422545,
    spendProverBytes: 226506134,
    whatWasMeasured: "Ed25519 registerPretzel and spendPretzel on Compact 0.36.1",
    latticeMeasured: false,
    rowCoefficients: 256,
    rowModulus: 7681,
    rowProverBytes: 113510138,
    rowCircuit: "pretzelRow256",
    fourRowsInOneCircuit: "zkir killed with signal 9",
    constraints: null,
    proverMemory: null,
    provingTime: null,
    proofSize: null,
    verifierCost: null,
    measured: false,
  },
};

/** Lattice verify is not linked. The crate asserts aarch64-apple-darwin. */
export function verifyPretzel() {
  return {
    ok: false,
    reason: "native-backend-unavailable",
    enforcement: "none",
    compactVerifies: "Ed25519",
    compactDoesNotVerify: "Pretzel-(4,4)",
  };
}

const CLASSES = new Set(PRETZEL.assetClasses);

/**
 * Fail closed for every asset class.
 * Ed25519 alone is refused. A Pretzel signature of the wrong length is refused.
 * Both lengths present is still refused on this host, because the lattice
 * verifier does not build here. Compact does not supply that check.
 */
export function acceptHybrid({ assetClass, pretzelSignature, ed25519Signature }) {
  if (!CLASSES.has(assetClass)) return { ok: false, reason: "class", enforcement: "none" };
  if (!(ed25519Signature instanceof Uint8Array) || ed25519Signature.length !== 64) {
    return { ok: false, reason: "ed25519", enforcement: "application" };
  }
  if (!(pretzelSignature instanceof Uint8Array) || pretzelSignature.length !== 1361) {
    return { ok: false, reason: "pretzel", enforcement: "application" };
  }
  return verifyPretzel();
}

export function hybridPretzel() {
  const row = acceptHybrid({
    assetClass: "fungible",
    pretzelSignature: new Uint8Array(1361),
    ed25519Signature: new Uint8Array(64),
  });
  return {
    "valid Pretzel + valid Ed25519": row.reason,
    "invalid Pretzel + valid Ed25519": acceptHybrid({
      assetClass: "nft",
      pretzelSignature: new Uint8Array(1360),
      ed25519Signature: new Uint8Array(64),
    }).reason,
    "valid Pretzel + invalid Ed25519": acceptHybrid({
      assetClass: "data",
      pretzelSignature: new Uint8Array(1361),
      ed25519Signature: new Uint8Array(63),
    }).reason,
    enforcement: "application",
    note: "These rows are refusals. They are not a completed Pretzel verification.",
  };
}
