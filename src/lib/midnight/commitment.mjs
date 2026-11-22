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

/** A later cell. commit(digest) wrote SHA-256 of the whole public seal file. The legacy cell above is unchanged. */
export const EPOCH_STATEMENT_CELL = {
  address: "5a43a086757f481bbc84e1a3b7727ca8156ce3f660c777ccdc2a0559e112d0ac",
  statement: "08d9cf7b7a5cf5904d1c73face564427127f16adc0425cab357b8ba4008f7ef7",
  stored: "a55dc93cc086e9134ac269450f6a17952f9b6c7f5d49e0768df483af504e8d31",
  stores: "SHA-256 of the exact UTF-8 bytes of the public seal file. JSON.stringify, no extra space, no trailing newline. The whole seal JSON, not the statement field and not the sentence.",
  deployTx: "b952cc6604d0754d59ee97746a29fcb7fa86af249c593c964bde6d58b4615f50",
  deployBlock: 217359,
  callTx: "f497c269f0e34fe874ef0e05e3800b9fca44fad42f854bbf7f963f6943441d3c",
  callBlock: 219124,
  verifierKeySha256: "a58c314c953f33bb4c0eaba643bf8d2a77cb4b4132ecf1d57f39b09631d2e5e2",
  source: "/papers/epoch-commit.compact",
  seal: "/papers/midnight-epoch-statement-seal.json",
  evidence: "/papers/midnight-epoch-statement.json",
};

/** Circuit-computed binding. Not a caller-supplied digest. Not an ML-DSA check. */
export const BIND_HASH_CELL = {
  address: "7cd89f0a37bd8e6b336317079a0803f7f2b8bbd3a3b5f18f78526bed82cf8a3a",
  fileHash: "a55dc93cc086e9134ac269450f6a17952f9b6c7f5d49e0768df483af504e8d31",
  statement: "08d9cf7b7a5cf5904d1c73face564427127f16adc0425cab357b8ba4008f7ef7",
  binding: "94d1653bbd335f4dd8d94d62c31a37c5b10561002ada8fc643dd88189761bbdb",
  callTx: "e8e9d54ef27abe2dcdd52b5ac8b364d5b9d2c4bb691ad7166a51ada6fbaa2566",
  callBlock: 221107,
  source: "/papers/bind-hash.compact",
  evidence: "/papers/midnight-binding.json",
};
