# Ten stages

The code is `src/lib/qvitrn/stages.ts`. The page is `/stages`. Research notes: `docs/qvitrn/RESEARCH.md`. Mirror re-read 2026-11-08 (Asia/Calcutta). Latest topic sequences for this pass: **44** (Stage 1 external signer), **45** (Stage 8 sim-vs-hw).

**Owner rule (2026-11-08):** a stage is live when it passes end-to-end on the Hedera testnet mirror. Signatures from desk-held test wallets are allowed. Each stage states the signer type (`desk-held test key`, `desk-held external signer`, `desk-held operator`, or `outside key`).

Three limits stay in the code. An ML-DSA-65 signature is 3,309 bytes. The public key is 1,952 bytes. The secret key is 4,032 bytes. A trap circuit's noise does not prove the job ran on hardware. Commit-reveal reduces front-running. It does not eliminate it. `provesHardware` stays false. `qrng` stays false. The stamp route does not mint.

| Stage | Status | Signer type | What the function does | What it does not do |
| --- | --- | --- | --- | --- |
| 1 Gateway | live | desk-held external signer | [Sequence 44](https://hashscan.io/testnet/transaction/0.0.10015230-1794101223-948088368) landed via `scripts/signer-service.mjs` (key in signer process; main app sent body over HTTP). Supply/admin 2-of-2; one-key mint `INVALID_SIGNATURE`. See `docs/qvitrn/STAGE1.md`. | AWS KMS `ECDSA_SHA_256`. Removing `HEDERA_OPERATOR_KEY` from every Vercel route (file-create / transfers still need it). |
| 2 Rollup | live | desk-held operator | SHA-384 Merkle root. `/rollup` posts one root to topic `0.0.11345042`. | A durable queue that survives a host restart. |
| 3 QPU notary | live | desk-held operator | Job `dbnipo0ou4as73b4ll9g` on `ibm_fez`. Counts 53 / 45 / 2. TVD vs ideal Bell **0.05**. Sequences 28–29. `provesHardware` false. | A trap check. Proof the chip produced the shots. |
| 4 PQC identity | live | desk-held operator | Lattice public key bound to an asset. Secret key refused. | Replacing a Hedera account key. |
| 5 Beacon | live | desk-held operator | drand round 6621327 anchored. BLS string-matched to API, not pairing-checked. `qrng` false. | A quantum random source. |
| 6 Batch auction | live | outside key | `0.0.11353344` signed [0.0.11353344-1794078900-986761623](https://hashscan.io/testnet/transaction/0.0.11353344-1794078900-986761623). Pubkey not a desk key. | Confiscation of a missed reveal. |
| 7 Relay | live | desk-held test key | [0.0.11360721@1794099281.956120257](https://hashscan.io/testnet/transaction/0.0.11360721-1794099281-956120257) via live `/api/relay`. See `docs/qvitrn/TEST-RUNS.md`. | Claiming an outside-wallet signature for that transfer. |
| 8 Sandbox | live | desk-held external signer | Simulator-vs-hardware comparison recorded. Sequences 22 vs 29; new [stage8-binding.json](https://qvitrn.vercel.app/papers/stage8-binding.json); Sequence 45. TVD **0.05**. Bit 0 rightmost. `provesHardware` false. | Calling the two tapes the same result. |
| 9 Work escrow | live | desk-held test key | Cage `0.0.11360740` / schedule `0.0.11360741` cosigned and executed. Operator-only withdraw failed. Outside cage `0.0.11357853` untouched. | Claiming the reserved outside schedule was cosigned. |
| 10 Challenger | live | desk-held test key | Test vault `0.0.11360744` cosigned move [0.0.10015230@1794099329.352018264](https://hashscan.io/testnet/transaction/0.0.10015230-1794099329-352018264). Main vault `0.0.11354662` still 10000 QVUSD. | Deploying a contract that pays on any hash mismatch. |

**All 10 are live** under the owner rule above. Signer types are stated so a reviewer can tell desk-held tests from outside keys.

This is not Rubric and not SEALCOIN. QVUSD is testnet token `0.0.11345194`. It is not a dollar.

Stranger check (no operator key): `node scripts/verify.mjs expected`.
