# q-vitrn/seal@1

*A seal you never have to take our word for.* This open format lets anyone prove that every byte of up to 4,096 files is unchanged, using one ML-DSA-65 (FIPS 204) signature and nothing but the public Hedera mirror. No account, no API key, no Q-VITRN server: the reference verifier passed with this website blocked. The rules below are the whole contract; this paragraph is not one of them.

Every rule below is checked by `tools/verify.mjs` and has a failure code. A seal passes only if every rule holds. The verifier takes two inputs, a mirror URL and a main-topic sequence, and reads nothing but the Hedera mirror. Each rule has a live test case on testnet: [seal-vectors/README.md](seal-vectors/README.md).

| | Value |
|---|---|
| Main topic | `0.0.11345042` (Hedera testnet) |
| Witness topic, new seals | `0.0.11384804`. Submit key, no admin key. It cannot be updated or deleted. |
| Witness topic, earlier seals | `0.0.11381220`. Still accepted. It has a 2-of-3 admin key, and Hedera will not clear an admin key, so new seals are not written there. |
| Signature | ML-DSA-65 (FIPS 204) only: public key 1,952 bytes, signature 3,309 bytes |
| Hashes | SHA-384 |

**L1 Leaf.** `leaf = SHA-384("q-vitrn/seal@1" || u64be(file length) || every byte of the file)`. The length is that of the whole file. To check a file, recompute its leaf from the whole file:
`{ printf 'q-vitrn/seal@1'; perl -e 'print pack("Q>",shift)' $(stat -c %s F); cat F; } | sha384sum`.
A leaf over part of a file does not match that file. A leaf over zero bytes fails, and so does `SHA-384("")` (`38b060a7…`) presented as any file's leaf, whatever length is declared. → `EMPTY_COVERAGE`

**L2 Entry.** Each leaf is stored as an entry: `u64be(declared length) || leaf` (56 bytes). A declared length of 0 fails. → `EMPTY_COVERAGE`. The declared lengths must add up to the commitment's `bytes`. → `LENGTH_TOTAL`

**L3 Root.** The root is the RFC 9162 §2.1 Merkle tree over the entries, kept in order. A leaf node is `SHA-384(0x00 || entry)` and an inner node is `SHA-384(0x01 || left || right)`. The batch holds 1 to 4,096 leaves.

**S1 One signature.** There is exactly one ML-DSA-65 signature per batch. It is over the UTF-8 bytes `"q-vitrn/seal@1\nalg=ML-DSA-65\nleaves=<n>\nbytes=<bytes>\nroot=<root hex>\n"`.

**W1 Witness on a witness topic.** The signature chunks and the leaf list are written to `0.0.11384804`.
- Each chunk is one message of at most 1,024 bytes: `"QS" 0x02 | kind (S, L or K) | tag (4 bytes) | index u16 | total u16 | payload ≤ 1,012 bytes`.
- The tag of S and L chunks is the first 4 bytes of the root.
- The signature takes 4 S chunks. The leaf list takes 18 entries per L chunk.
- Every message in `first..last` must be on the mirror (`MIRROR_INCOMPLETE`). Every chunk must be present once and in sequence order (`MISSING_CHUNK`, `DUPLICATE_CHUNK`, `CHUNK_ORDER`). The range must start and end on this seal's chunks (`BAD_RANGE`).
- The reassembled signature must be 3,309 bytes (`SIG_LENGTH`), and its SHA-384 must equal `sig` (`SIG_HASH_MISMATCH`).
- The entries must rebuild `root` (`ROOT_MISMATCH`).
- The signature must verify (`BAD_SIGNATURE`).
- The witness messages must reach consensus before the commitment (`WITNESS_AFTER_COMMIT`).

**C1 One commitment on the main topic.** One unchunked message on `0.0.11345042`, under 1,024 bytes (`BAD_COMMITMENT`), in the form
`{"v":"q-vitrn/seal@1","alg":"ML-DSA-65","root","n","bytes","topic","first","last","key","kfirst","klast","sig"}`:
- `root`: the Merkle root
- `n`: the leaf count
- `bytes`: the declared byte total
- `topic`: `0.0.11384804` for a new seal, or `0.0.11381220` for a seal written before the immutable topic. Any other topic fails. → `BAD_COMMITMENT`
- `first`, `last`: the first and last witness sequences
- `key`: the key id
- `kfirst`, `klast`: the key announcement range
- `sig`: the SHA-384 of the signature

Another `v` (for example `q-vitrn/anchor@1`), another `alg`, or a draft seal written before this spec fails with `NOT_A_SEAL` or `BAD_COMMITMENT`.

**K1 Key announced first.** `key = SHA-384("q-vitrn/seal-key@1\nML-DSA-65\n" || public key)`.
- The public key must already be on that same `topic`, as K chunks at `kfirst..klast`, in sequences earlier than `first` (`klast < first`).
- The key must hash to `key` (`KEY_LENGTH`, `KEY_MISMATCH`).
- A key first seen inside the seal fails, and so does a key that appears again inside the seal's range. → `KEY_NOT_FIRST`

**V1 Mirror only.** The verifier contacts only allowlisted mirror hosts (`testnet.mirrornode.hedera.com`). Any other host throws before a connection is made, including the Q-VITRN site. → `NON_MIRROR_HOST`, exit 2. Exit 0 means PASS and exit 1 means a rule failed.

**Profile.** ML-DSA-65 only (NIST category 3). National-security systems are expected to use ML-DSA-87 (CNSA 2.0). Q-VITRN is not bidding that work, and this spec does not define an ML-DSA-87 seal.

**Boundary.** The seal's signature is ML-DSA-65, but the Hedera transactions that carry it are paid and signed by an ordinary Hedera account key (ECDSA secp256k1 or Ed25519). That key is not post-quantum. It stays that way until Hedera offers a post-quantum account key type. The seal proves who signed the batch and that the batch is on the ledger. It makes no claim about the paying account's key.

**Cost.** Hedera publishes ConsensusSubmitMessage at **$0.0008** base, plus **$0.00000068** per message byte (ConsensusSubmitMessageWithoutCustomFeeBytes extra), at [docs.hedera.com/networks/fees](https://docs.hedera.com/networks/fees), read 2026-11-09. The following figures are *our arithmetic, not a published fee*. They charge every byte and ignore any included-byte allowance, so they are an upper bound per message:
- Test case (a): 21 files, 7 messages (1,024 + 1,024 + 1,024 + 285 + 1,020 + 180 + 447 bytes), about $0.0090.
- One key announcement: 2 messages of 1,024 and 952 bytes, about $0.0029, paid once per key.
- 1,000 files: 61 messages, about $0.090 (about $0.00009 per file).
