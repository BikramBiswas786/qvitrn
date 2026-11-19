/**
 * What the Preview commitment cell actually stores.
 * The circuit takes a caller-supplied 32-byte digest. It does not hash a seal JSON.
 * Compact persistentHash is SHA-256, and this sentence's SHA-256 is the cell.
 * Public sources compiled with Compact toolchain 0.36.1 (language 0.28.0).
 * See /papers/compact-build.json for the build record and verifier-key hashes.
 * Deployed cell bytecode identity is not proven (proof server not run in deployment).
 */

export const COMMITMENT_ADDRESS = "6847a6bf312f1eb46d07f0bc8277b3426949390170b0efa2d2bc1913fa9a0e17";

/** Exact UTF-8 preimage. The newline is one byte, not the two characters backslash-n. */
export const COMMITMENT_SENTENCE = "qvitrn/midnight-epoch-commit@1\nThe public SHA-256 of this sentence is the contract state.";

export const COMMITMENT_SHA256 = "6703ccf7091af2fe3a09b8b7e27811ba14edc8b17e930571f685e7654fe66a2b";

export const COMMITMENT = {
  address: COMMITMENT_ADDRESS,
  sentence: COMMITMENT_SENTENCE,
  sha256: COMMITMENT_SHA256,
  entryPoint: "commit",
  block: 163610,
  callTx: "8869231d9c2a568199a3b775b0e2c7ad320d2cdacc8216ebbbb4309c876caf32",
  source: "/papers/epoch-commit.compact",
  memberSource: "/papers/member-allowlist.compact",
  evidence: "/papers/midnight-commitment.json",
  build: "/papers/compact-build.json",
};
