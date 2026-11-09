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
