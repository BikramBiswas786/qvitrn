/**
 * What the Preview commitment cell actually stores.
 * The circuit takes a caller-supplied 32-byte digest. It does not hash a seal JSON.
 * Compact persistentHash is SHA-256, and this sentence's SHA-256 is the cell.
 * The public sources compile with toolchain 0.36.1. See public/papers/compact-build.json.
 * The indexed cell is a legacy deployment: the digest matches, the verifier key does not.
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
  label: "legacy build, source match unproven",
};

/** A later cell. commit(digest) wrote the epoch statement itself. The legacy cell above is unchanged. */
export const EPOCH_STATEMENT_CELL = {
  address: "5a43a086757f481bbc84e1a3b7727ca8156ce3f660c777ccdc2a0559e112d0ac",
  statement: "f27f5785fb3efeb76dc578e476de6a1b7b15dbbddbb5ef14ba7fd177deb9b048",
  deployTx: "b952cc6604d0754d59ee97746a29fcb7fa86af249c593c964bde6d58b4615f50",
  deployBlock: 217359,
  callTx: "3f4bb4307093a8be01dd160c12dcbe847da2c656a2ff5286f62847eb0c8c03d6",
  callBlock: 217362,
  verifierKeySha256: "a58c314c953f33bb4c0eaba643bf8d2a77cb4b4132ecf1d57f39b09631d2e5e2",
  source: "/papers/epoch-commit.compact",
  seal: "/papers/midnight-epoch-statement-seal.json",
  evidence: "/papers/midnight-epoch-statement.json",
};
