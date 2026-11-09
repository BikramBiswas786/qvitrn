# q-vitrn/seal@1: full-file batch seal

Status: testnet (Hedera testnet, main topic `0.0.11345042`, material topic `0.0.11381220`). Written 2026-11-09.
Reference code: `src/lib/qvitrn/seal-core.mjs`. Standalone verifier: `tools/verify.mjs` (also served at `/tools/verify.mjs`).
Test vectors: `docs/qvitrn/seal-vectors/`.

A seal binds a batch of files to one lattice signature. Every byte of every file is covered. The signature, the public key
and the leaf list are stored as topic messages, so a verifier needs only a Hedera mirror node.

## 1. Leaf

```
leaf = SHA-384( "q-vitrn/seal@1" || u64be(length) || file[0 .. length) )
```

- `"q-vitrn/seal@1"` is 14 ASCII bytes, `u64be` is the file length in bytes as 8 bytes big-endian, then the entire file.
- There is no exclusion range and no offset. A partial range is not a valid seal.
- A file of length 0 cannot be sealed. A verifier refuses any batch that contains `SHA-384("")`
  (`38b060a7…`) or the leaf of a zero-length range, whatever file it is offered for.
- To check a file, a verifier hashes the file it holds, in full, with its real length, and looks for that leaf.

## 2. Merkle tree

RFC 9162 section 2.1 with SHA-384, over the leaves in batch order (no sorting):

```
MTH({d0})       = SHA-384(0x00 || d0)
MTH(D[n]), n>1  = SHA-384(0x01 || MTH(D[0:k]) || MTH(D[k:n]))   k = largest power of two < n
```

The `0x00` / `0x01` prefixes separate leaf hashes from node hashes. Inclusion proofs are RFC 9162 audit paths, checked with
the algorithm of section 2.1.3.2. A proof file is JSON:
`{"v":"q-vitrn/seal-proof@1","topic","seq","index","n","leaf","path":[hex…]}`.

## 3. Signature

One signature per batch, over these exact UTF-8 bytes:

```
q-vitrn/seal@1\n
profile=<ML-DSA-65|ML-DSA-87>\n
payer=<Hedera account id that paid for the batch>\n
leaves=<leaf count>\n
root=<root, lowercase hex>\n
```

FIPS 204 ML-DSA, pure mode, empty context string.

| Profile | NIST category | Public key | Signature | Signature chunks |
|---|---|---|---|---|
| `ML-DSA-65` (default) | 3 | 1,952 bytes | 3,309 bytes | 4 |
| `ML-DSA-87` | 5 | 2,592 bytes | 4,627 bytes | 5 |

Sizes are from FIPS 204, Table 2. ML-DSA-87 is the parameter set CNSA 2.0 names for national security systems.

Key id: `SHA-384( "q-vitrn/seal-key@1\n" || profile || "\n" || public key )`, hex.

## 4. Frames on the material topic

A Hedera topic message holds at most 1,024 bytes ([Hedera docs, submit a message](https://docs.hedera.com/hedera/sdks-and-apis/sdks/consensus-service/submit-a-message)).
Each witness message is one frame, one message, no SDK chunking:

```
"QS" 0x01 | kind (1) | tag (4) | index u16be (0-based) | total u16be | payload (≤ 1,012 bytes)
kind: 'K' public key, 'S' signature, 'L' leaf list
tag:  first 4 bytes of the key id (K) or of the root (S, L)
```

- `K`: the public key, cut into 1,012-byte payloads (2 frames for ML-DSA-65, 3 for ML-DSA-87).
- `S`: the signature, cut into 1,012-byte payloads.
- `L`: the leaves in batch order, 21 leaves (1,008 bytes) per frame, the last frame shorter.
- Order on the topic: all `S` frames, then all `L` frames. Within a kind, frames appear in index order.

## 5. Key first

The public key is announced (its `K` frames) on the material topic **in sequences before** the seal's first witness message.
A key that first appears inside the seal's witness range does not count: the seal fails. Topic sequence order is the
log; there is no certificate and no expiry. The key is in the record.

## 6. Commitment on the main topic

One message on the main topic, compact JSON, under 600 bytes (the vectors are 454 to 459 bytes):

```json
{"v":"q-vitrn/seal@1","profile":"ML-DSA-65","root":"<96 hex>","n":23,"payer":"0.0.x","mat":"0.0.11381220",
 "first":99,"last":104,"key":"<96 hex key id>","kfirst":94,"klast":95,"sig":"<96 hex SHA-384 of the signature>"}
```

`first..last` is the witness range (`S` then `L` frames), `kfirst..klast` the key announcement.

## 7. Verification (fail closed)

A verifier is given a mirror URL, the main topic and a sequence (and optionally files and proof files). It contacts only that
mirror. It passes only if every rule holds:

1. The message is `q-vitrn/seal@1` JSON under 600 bytes with well-formed fields (`NOT_A_SEAL`, `BAD_COMMITMENT`).
2. `klast < first` (`KEY_NOT_FIRST`). Every message `kfirst..klast` is on the mirror (`MIRROR_INCOMPLETE`); the `K` frames
   reassemble complete, unique, in order (`MISSING_CHUNK`, `DUPLICATE_CHUNK`, `CHUNK_ORDER`), to a key of the profile's length
   whose key id equals `key` (`KEY_LENGTH`, `KEY_MISMATCH`).
3. Every message `first..last` is on the mirror. `first` and `last` are frames of this seal. The signer's `K` frames do not
   appear inside the range (`KEY_NOT_FIRST`).
4. The `S` frames reassemble to exactly the profile's signature length (`SIG_LENGTH`) and `SHA-384(signature) = sig`
   (`SIG_HASH_MISMATCH`). All `S` frames come before the first `L` frame.
5. The `L` frames reassemble to exactly `48 × n` bytes (`LEAF_COUNT`). No leaf is an empty-coverage leaf (`EMPTY_COVERAGE`).
   The RFC 9162 root over the leaves equals `root` (`ROOT_MISMATCH`).
6. The commitment's consensus time is later than every witness frame's (`WITNESS_AFTER_COMMIT`).
7. ML-DSA verifies the signature over section 3's bytes with the announced key (`BAD_SIGNATURE`).
8. For each file: it is not empty (`EMPTY_FILE`), its leaf is in the list (`FILE_NOT_IN_BATCH`), and its inclusion path reaches
   the root (`BAD_INCLUSION`). For each proof file: it names this seal and its path reaches the root (`BAD_PROOF`).

`verify.mjs` exits 0 only when all rules pass, 1 on a failed rule, 2 on usage or mirror errors, 3 for a message that predates
seal@1. Messages written by other services on the material topic may sit between frames; frames are matched by kind and tag.

## 8. Boundary

The seal is post-quantum: a signature under ML-DSA, over a root that covers every byte. The Hedera account that paid for the
messages is not. It signs with ECDSA or Ed25519 until Hedera ships a post-quantum account key type (Hedera's April 2026 post
targets FN-DSA around 2027). A party who later forges that account key can submit new messages, so it can write new seals
under keys it controls. It cannot change an old root: topic messages are immutable, each carries the topic's running hash, and
an old seal still verifies only against the key announced before it. Relying parties should pin the key id they trust.

On testnet the material topic has an admin key and a submit key held by the desk operator; deleting the topic would remove the
witness from the mirror. The mainnet plan (`MAINNET-PLAN.md`) uses a topic without an admin key.

## 9. Cost

Fees from Hedera's published schedule ([docs.hedera.com/networks/fees](https://docs.hedera.com/networks/fees), system file
`0.0.113`, read 2026-11-09): `ConsensusSubmitMessage` $0.0008, plus `ConsensusSubmitMessageWithoutCustomFeeBytes` $0.00000068 per
byte above the 100 bytes included in the base fee ([fee model](https://docs.hedera.com/learn/core-concepts/fee-model)). So a full
1,024-byte frame is $0.0008 + 924 × $0.00000068 = **$0.00143**.

| Item | Messages | By the published schedule | Measured on testnet |
|---|---|---|---|
| Key announcement, ML-DSA-65 (once per key) | 2 | $0.0028 | – |
| Seal of 1 file, ML-DSA-65 (4 S + 1 L + commitment) | 6 | **$0.0071** | – |
| Seal of 23 files (vector v01) | 7 | $0.0085 | 0.0597 HBAR = $0.0041 |
| Seal of 1,000 files (vector v12: 4 S + 48 L + commitment) | 53 | **$0.0744**, $0.000074 per file | 0.6017 HBAR = $0.0410 |
| Seal of 5 files, ML-DSA-87 (vector v10) | 7 | $0.0088 | 0.0643 HBAR = $0.0044 |

"Measured" is the `charged_tx_fee` the testnet mirror reports for each message of the vector, summed, at the mirror's
exchange rate at the time (`/api/v1/network/exchangerate`: 30,000 HBAR = 204,592 cents, so $0.0682 per HBAR). The measured
fees fit about $0.0001 + $0.00000068 per byte per message, below the published base; the schedule column is the one to plan
with. Raw numbers: `docs/qvitrn/seal-vectors/costs.json`.
