# q-vitrn/seal@1 test vectors

Every vector is a real seal on Hedera testnet: commitment on main topic `0.0.11345042`, witness on material topic
`0.0.11381220`. Written by `scripts/seal/write-vectors.mjs` on 2026-11-09 (IST), checked by `scripts/seal/run-vectors.mjs`,
which runs `tools/verify.mjs` on each one. Spec: [`../SEAL-SPEC.md`](../SEAL-SPEC.md).

Keys announced first (material topic):
- ML-DSA-65 key `cba4f8220494f972…` at [#94..#95](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11381220/messages?sequencenumber=gte:94&sequencenumber=lte:95)
- ML-DSA-87 key `a0928305dba5d36c…` at [#96..#98](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11381220/messages?sequencenumber=gte:96&sequencenumber=lte:98)

The signer seeds of these test keys are kept off the repo. Payer field: `0.0.10015230` (the testnet desk operator, which paid the
messages). Bad vectors are signed correctly, so each fails only for its stated reason.

| Vector | What | Files checked | Commitment | Witness | Expected | verify.mjs |
|---|---|---|---|---|---|---|
| v01 | Valid batch, ML-DSA-65, 23 files (2 leaf chunks) | batch-01.txt, batch-02.txt, batch-03.txt … | [#606](https://hashscan.io/testnet/topic/0.0.11345042/message/606) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/606) | [#99..#104](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11381220/messages?sequencenumber=gte:99&sequencenumber=lte:104&limit=100) | `PASS` | `PASS` (exit 0) |
| v02 | One-byte edit of batch-07.txt checked against v01 | batch-07-one-byte-edit.txt | [#606](https://hashscan.io/testnet/topic/0.0.11345042/message/606) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/606) | same as v01 | `FILE_NOT_IN_BATCH` | `FILE_NOT_IN_BATCH` (exit 1) |
| v03 | Missing chunk: signature chunk 3 of 4 never written | small-a.txt, small-b.txt, small-c.txt | [#607](https://hashscan.io/testnet/topic/0.0.11345042/message/607) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/607) | [#105..#108](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11381220/messages?sequencenumber=gte:105&sequencenumber=lte:108&limit=100) | `MISSING_CHUNK` | `MISSING_CHUNK` (exit 1) |
| v04 | Key not announced first: the signer key first appears inside the seal | small-a.txt, small-b.txt, small-c.txt | [#608](https://hashscan.io/testnet/topic/0.0.11345042/message/608) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/608) | [#109..#115](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11381220/messages?sequencenumber=gte:109&sequencenumber=lte:115&limit=100) | `KEY_NOT_FIRST` | `KEY_NOT_FIRST` (exit 1) |
| v05 | Empty-string hash: a leaf equal to SHA-384("") offered for a 3,995,383-byte file | big-3995383.bin | [#609](https://hashscan.io/testnet/topic/0.0.11345042/message/609) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/609) | [#116..#120](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11381220/messages?sequencenumber=gte:116&sequencenumber=lte:120&limit=100) | `EMPTY_COVERAGE` | `EMPTY_COVERAGE` (exit 1) |
| v06 | Empty range: a leaf over zero bytes (declared length 0) | small-b.txt | [#610](https://hashscan.io/testnet/topic/0.0.11345042/message/610) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/610) | [#121..#125](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11381220/messages?sequencenumber=gte:121&sequencenumber=lte:125&limit=100) | `EMPTY_COVERAGE` | `EMPTY_COVERAGE` (exit 1) |
| v07 | Wrong length: small-c.txt hashed with a declared length one byte short | small-c.txt | [#611](https://hashscan.io/testnet/topic/0.0.11345042/message/611) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/611) | [#126..#130](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11381220/messages?sequencenumber=gte:126&sequencenumber=lte:130&limit=100) | `FILE_NOT_IN_BATCH` | `FILE_NOT_IN_BATCH` (exit 1) |
| v08 | Partial range: batch-23.bin sealed over its first 2,048 of 4,096 bytes | batch-23.bin | [#612](https://hashscan.io/testnet/topic/0.0.11345042/message/612) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/612) | [#131..#135](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11381220/messages?sequencenumber=gte:131&sequencenumber=lte:135&limit=100) | `FILE_NOT_IN_BATCH` | `FILE_NOT_IN_BATCH` (exit 1) |
| v09 | Reordered chunks: signature chunks written 1, 3, 2, 4 | small-a.txt, small-b.txt, small-c.txt | [#613](https://hashscan.io/testnet/topic/0.0.11345042/message/613) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/613) | [#136..#140](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11381220/messages?sequencenumber=gte:136&sequencenumber=lte:140&limit=100) | `CHUNK_ORDER` | `CHUNK_ORDER` (exit 1) |
| v10 | Valid batch, ML-DSA-87 profile, 5 files (signature in 5 chunks) | p87-1.txt, p87-2.txt, p87-3.txt … | [#614](https://hashscan.io/testnet/topic/0.0.11345042/message/614) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/614) | [#141..#146](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11381220/messages?sequencenumber=gte:141&sequencenumber=lte:146&limit=100) | `PASS` | `PASS` (exit 0) |
| v11 | Flipped byte in the signature (commitment hashes the flipped bytes) | small-a.txt, small-b.txt, small-c.txt | [#615](https://hashscan.io/testnet/topic/0.0.11345042/message/615) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/615) | [#147..#151](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11381220/messages?sequencenumber=gte:147&sequencenumber=lte:151&limit=100) | `BAD_SIGNATURE` | `BAD_SIGNATURE` (exit 1) |
| v12 | Valid 1,000-file batch, ML-DSA-65 (cost measurement) | thousand-0000.txt, thousand-0999.txt | [#616](https://hashscan.io/testnet/topic/0.0.11345042/message/616) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/616) | [#152..#203](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11381220/messages?sequencenumber=gte:152&sequencenumber=lte:203&limit=100) | `PASS` | `PASS` (exit 0) |
| legacy | Pre-spec stamp, `q-vitrn/anchor@1` | – | [#578](https://hashscan.io/testnet/topic/0.0.11345042/message/578) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/578) | `mat: 0.0.11381220/63/6/…` | `LEGACY` | `LEGACY` (exit 3) |

Files are in `files/`. Two are generated, not committed: `big-3995383.bin` (3,995,383 bytes) and `thousand-NNNN.txt`;
`run-vectors.mjs` builds them from `q-vitrn/seal-vectors/...` SHA-384 streams (see the script).

## Run them

```
npm i @noble/post-quantum@0.7.1 @noble/hashes@2.4.0      # or use the repo's node_modules
node tools/verify.mjs --seq 606 --file docs/qvitrn/seal-vectors/files/batch-01.txt     # exit 0
node tools/verify.mjs --seq 606 --file docs/qvitrn/seal-vectors/files/batch-07-one-byte-edit.txt   # exit 1
node scripts/seal/run-vectors.mjs --guard                 # all vectors, network logged and limited to the mirror
```

## No-website run

`run-no-website.json` is the run above inside a private mount namespace whose `/etc/hosts` sends `qvitrn.vercel.app`,
`qvitrn-desk.vercel.app`, `vercel.app` and `vercel.com` to `0.0.0.0` (`curl https://qvitrn.vercel.app` gave no answer there),
with `net-guard.mjs` preloaded to refuse and log any host other than `testnet.mirrornode.hedera.com`. Result: all
13 cases gave the expected result; the only host resolved or fetched was the mirror
(fetch testnet.mirrornode.hedera.com x36; allowed dns testnet.mirrornode.hedera.com x13).

Sequence 578 predates the spec. Its ML-DSA-65 signature does verify from the mirror witness (`mat:` field), but it signs a job
record rather than a full-file leaf, has no Merkle root or leaf list, and its key travels inside the same witness instead of
being announced first. `verify.mjs` reports it as `LEGACY` (exit 3). v01 (#606) and the batches from `/seal` are the
spec-compliant seals.

## Cost

`costs.json`: per-message `charged_tx_fee` from the mirror for every vector, summed per vector, with the published-schedule
estimate next to it. See SEAL-SPEC section 9.
