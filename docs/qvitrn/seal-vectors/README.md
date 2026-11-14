# q-vitrn/seal@1 test cases (Hedera testnet)

Don't trust the verifier, test it: one real batch that must pass and four tampered seals that must each fail with the right code, all live on testnet.

Written by `scripts/seal/write-vectors.mjs`, with the raw record in [vectors.json](vectors.json) and the files in [files/](files/). Signer key `2344ba71d5c799a1…`, announced on material topic `0.0.11381220` at #298..#299 ([mirror](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11381220/messages/298), [Hashscan](https://hashscan.io/testnet/transaction/1794241184.445329104)).

Check any case with nothing but its sequence: `node tools/verify.mjs https://testnet.mirrornode.hedera.com <seq>`. Run logs (stdout plus exit code): [online](../seal-runs/run-online/), [site down](../seal-runs/run-site-down/).

| Case | Main seq | How it is built | Expected | Mirror | Hashscan |
|---|---|---|---|---|---|
| (a) real batch | 694 | 21 files `a-01.txt`..`a-21.bin` (5,887 bytes); witness #300..#305 | PASS, exit 0 | [694](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/694) | [tx](https://hashscan.io/testnet/transaction/1794241189.661196614) |
| (b) one flipped byte | 695 | One byte of leaf 1 in the leaf-list chunk flipped after signing; the commitment keeps the signed root | ROOT_MISMATCH, exit 1 | [695](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/695) | [tx](https://hashscan.io/testnet/transaction/1794241193.981279233) |
| (c) missing chunk | 697 | Signature chunk 3 of 4 never written | MISSING_CHUNK, exit 1 | [697](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/697) | [tx](https://hashscan.io/testnet/transaction/1794241227.944976092) |
| (d) key not announced first | 698 | Signer key chunks written inside the seal (#320..#321, after signature chunk 1 at #319) | KEY_NOT_FIRST, exit 1 | [698](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/698) | [tx](https://hashscan.io/testnet/transaction/1794241233.405112104) |
| (e) empty-file hash for a real file | 699 | Leaf 0 = SHA-384("") (`38b060a7…`) with declared length 3,995,383; validly signed | EMPTY_COVERAGE, exit 1 | [699](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/699) | [tx](https://hashscan.io/testnet/transaction/1794241237.965357044) |

Main #696 is an earlier copy of case (c), committed by a writer run that was interrupted before it recorded the sequence. It fails the same way (MISSING_CHUNK) and is not part of the set.
