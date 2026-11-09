# Seal E2E, phase 2 (live, 2026-11-09 IST)

Site https://qvitrn.vercel.app at commit 37b5697. Hedera testnet. Main topic 0.0.11345042, material topic 0.0.11381220, payment side topic 0.0.11380093. Raw records: [seal-runs/e2e-phase2/](seal-runs/e2e-phase2/).

## User E2E (scripts/e2e/seal-user.mjs)

Setup: a brand-new wallet 0xa0e3a9e6…434b, driven through Playwright with an injected EIP-1193 provider standing in for MetaMask.

1. Opened /seal and connected the wallet. **Set up this wallet** created account 0.0.11383264 with 0.5 HBAR, 10 QVUSD and 50 QVUSD credit, in 5 s. ![wallet](screenshots/seal/1-seal-wallet.png)
2. Picked 5 files (304,213 bytes). The leaves were computed in the browser. **Seal 5 files (1 QVUSD)** took 43 s and did the following:
   - Payment: side topic [#798](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11380093/messages/798), spend@1, service seal, 1 QVUSD.
   - Key announced first: material #362..#363.
   - Witness: material #364..#372. The signature is #364, #366, #368, #370 and the leaf list is #372. Four messages from the concurrent API run are interleaved.
   - Commitment: main [#728](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/728) ([Hashscan](https://hashscan.io/testnet/transaction/1794241937.901307975)).
   ![result](screenshots/seal/2-seal-result.png)
3. /verify#728 with all 5 files and 5 proofs: **PASS**. Hosts contacted during the check: testnet.mirrornode.hedera.com only. ![pass](screenshots/seal/3-verify-pass.png)
4. /verify#728 with minutes.txt edited by one byte: the seal still holds, and the file fails with **FILE_NOT_IN_BATCH**. Hosts contacted: the mirror only. ![edited](screenshots/seal/4-verify-edited-fail.png)
5. `node tools/verify.mjs https://testnet.mirrornode.hedera.com 728`: **PASS, exit 0** ([output](seal-runs/e2e-phase2/verify-mjs-728.txt)).

## API E2E (scripts/e2e/seal-api.mjs)

Setup: fresh wallet, account 0.0.11383263, starting credit 50 QVUSD.

| Check | Result |
|---|---|
| Precheck: SHA-384("") presented for a 3,995,383-byte file | 400, not charged |
| Precheck: zero-length leaf | 400 |
| Precheck: flipped signature byte | 400 |
| Precheck: declared length changed | 400 |
| Precheck: 257 leaves | 400 |
| Precheck: ML-DSA-87 request | 400, "Only ML-DSA-65" |
| Credit after the prechecks | 50, unchanged |
| Pay 1 QVUSD | side [#799](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11380093/messages/799) |
| Seal 10 files (1.0 MB) | main [#729](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/729) ([Hashscan](https://hashscan.io/testnet/transaction/1794241939.281638104)) in 8.9 s. Key #365..#367, witness #369..#375 |
| Replay the same payment | the same #729, `already: true`, no second write |
| Pay for a different batch, then seal | 402. Payment at side [#800](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11380093/messages/800) |
| Automatic refund | side [#802](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11380093/messages/802), refund@1. A second refund returns "already refunded" |
| `tools/verify.mjs` #729 | PASS, exit 0 ([output](seal-runs/e2e-phase2/verify-mjs-729.txt)) |
| Credit at the end | 49 (2 paid, 1 refunded) |

## The UI- and API-made seals with the site blocked

`SEQS="ui:728:PASS api:729:PASS" sudo scripts/seal/run-site-down.sh …` ran in the same blocked namespace as step 4 (DNS sinkhole for *.vercel.app and vercel.com, plus /etc/hosts entries).

- curl to the site fails with exit 7. The mirror answers 200.
- `tools/verify.mjs` passes #728 and #729, exit 0, with output identical to the online run.
- Logs: [run-online-phase2/](seal-runs/run-online-phase2/), [run-site-down-phase2/](seal-runs/run-site-down-phase2/).

## Phase 3: speed, big batches, stress (live, 2026-11-09 22:50–23:10 IST, build 8a0f413)

SEAL-SPEC.md and `tools/verify.mjs` are unchanged, and every seal below passes the same verifier. M = `https://testnet.mirrornode.hedera.com/api/v1/topics`.

What changed in the desk:

- **One request pays and seals.** The ML-DSA-65 spend is checked before any charge, and the browser skips the separate precheck call.
- **Pipelined witness.** Frames go to one node back to back. Receipts are read afterwards, and their sequence numbers are checked in index order (CHUNK_ORDER). If the order is wrong or the range exceeds 400, the witness is rewritten further on. The old frames then lie before `first` and don't count, which is the rule verify.mjs already applies.
- **Key announced once, at setup**, as two K frames whose order is checked. Seals reuse that announcement, so `klast < first` always holds and the witness holds only this seal's S and L frames.
- **Up to 4096 files.** The witness is written over as many requests as it needs (step `continue` with the same payment). One root, one signature and one commitment; the price is 1 QVUSD.
- **Replay safety.** The same spend or payment returns the same seal. A payment used for a different batch gets 409, and a refunded payment can't seal.

| Run | Result |
|---|---|
| Fresh MetaMask user on /seal (`scripts/e2e/seal-user.mjs`) | 5 files, main [#789](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/789), witness [#1534..#1538](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11381220/messages?sequencenumber=gte:1534&sequencenumber=lte:1538). **4.3 s from Seal to the result**; server marks: paid 0.9 s, witness 1.9 s, commitment 2.6 s. /verify PASS, an edited file FILE_FAIL, verify.mjs PASS ([log](final-round/seal-user/run.log)) |
| 22 parallel batches from 22 fresh wallets | 22/22 (main #762–#783); minimum 4.1 s, median 4.9 s, maximum 5.6 s |
| Same wallet, 3 batches at once | 3/3 (#784–#786); nonce 0→3, credit 50→47 |
| 4096 files | main [#787](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/787), witness [#1229..#1460](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11381220/messages?sequencenumber=gte:1229&sequencenumber=lte:1460&limit=100) (232 messages), 26.8 s over 5 requests |
| 1200 files, continue path forced | main [#788](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11345042/messages/788), witness #1461..#1531, 2 requests |
| Replays, refund once, refunded payment | All refused or answered `already`, with nothing charged twice ([stress run](final-round/stress/run.log)) |
| tools/verify.mjs, online | 27/27 PASS ([outputs](final-round/stress/)) |
| tools/verify.mjs with `*.vercel.app` and vercel.com blocked | #789, #787, #788 and #762 PASS ([log](final-round/site-down-seals/summary.txt)); vectors a–e give exactly their expected codes ([log](final-round/site-down-vectors/summary.txt)) |

`/tools/SEAL-SPEC.md` → `/tools/seal-vectors/README.md` now resolves on the site (published by `scripts/seal/publish-docs.mjs`, with an index page for every directory).
