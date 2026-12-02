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
  parameterTag: "PZRU1-R4-N0001",
  linkError: "unsupported target: PRETZEL (4,4) requires little-endian macOS AArch64",
  kat: {
    source: "crates/pretzel-4-4/kat/pretzel-kat.txt",
    vectors: 3,
    publicKeyBytes: 1742,
    signatureBytes: 1361,
    vector0: {
      messageBytes: 0,
      contextBytes: 0,
      publicKeySha256: "3d68b0bb0c1404eb6b018e869161d2780d6cb7c1dbcd322b37589d102ee4384e",
      signatureSha256: "c66951d1408923ec5089ab9bf1213ce1186e3dc9dc8bf44aa190b7206e5118de",
      verified: false,
    },
  },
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
    rows2Circuit: "pretzelRows2",
    rows2ProverBytes: 227080668,
    rows3Circuit: "pretzelRows3",
    rows3ProverBytes: 227385564,
    rows3ZkirBytes: 2963473,
    fourRowsInOneCircuit: "zkir killed with signal 9",
    hybridCircuit: "hybridTransition",
    hybrid32ProverBytes: 226536709,
    hybrid32Checks: "Ed25519 and 32 coefficients at q = 7681",
    hybrid64ProverBytes: 226569178,
    hybrid64Checks: "Ed25519 and 64 coefficients at q = 7681",
    hybrid128WithEd25519: "zkir killed with signal 9",
    hybridFullRowWithEd25519: "zkir killed with signal 9",
    verifiesPretzelSignature: false,
    outcome: "native-extension-required",
    builtin: "pretzel44Verify",
    builtinCompilerResult: "unbound identifier pretzel44Verify",
    row256Instructions: 11523,
    rows3Instructions: 34563,
    hybrid64Instructions: 3168,
    hybrid64VerifierBytes: 2649,
    constraints: null,
    proverMemory: null,
    provingTime: null,
    proofSize: null,
    verifierCost: null,
    measured: false,
  },
};

const TAG = new TextEncoder().encode("PZRU1-R4-N0001");

/** Structural check of the published encoding. This is not signature verification. */
export function encodingOf(publicKey, signature) {
  if (!(publicKey instanceof Uint8Array) || publicKey.length !== 1742) return "public-key";
  for (let i = 0; i < TAG.length; i += 1) if (publicKey[i] !== TAG[i]) return "parameter";
  if (!(signature instanceof Uint8Array) || signature.length !== 1361) return "signature";
  return "";
}

/** Lattice verify is not linked. The crate asserts aarch64-apple-darwin. */
export function verifyPretzel(publicKey, signature) {
  const encoding = publicKey || signature ? encodingOf(publicKey, signature) : "";
  if (encoding) return { ok: false, reason: encoding, enforcement: "none", compactVerifies: "Ed25519", compactDoesNotVerify: "Pretzel-(4,4)" };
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
