# Ten stages

The code is `src/lib/qvitrn/stages.ts`. The page is `/stages`.

Three limits stay in the code. An ML-DSA-65 signature is 3,309 bytes. The public key is 1,952 bytes. The secret key is 4,032 bytes. A trap circuit's noise does not prove the job ran on hardware. Commit-reveal reduces front-running. It does not eliminate it.

| Stage | Status | What the function does | What it does not do |
| --- | --- | --- | --- |
| 1 Gateway | partial | Token bucket, ML-DSA check, payee allowlist, intent replay check. | Hardware key module. User-signed HBAR transfer. |
| 2 Rollup | live | SHA-384 Merkle root. `/rollup` posts one root to topic `0.0.11345042` and appends those leaves to `data/rollup-queue.json` on that machine. | A queue that survives a Netlify restart. That disk is ephemeral. |
| 3 QPU notary | partial | Job `dbnhnloqtr0c73ad3vdg` failed on `ibm_fez` with error 1517. The transpiled job is `dbnipo0ou4as73b4ll9g`. Duplicate `dbnj1fs4148s73914em0` was cancelled. | Counts. A topic anchor of a hardware result. Proof of hardware. |
| 4 PQC identity | live | Binds an asset id to a 1,952-byte ML-DSA public key. A 4,032-byte secret key is rejected. | Replacing a Hedera account key. |
| 5 Entropy | refused | Commit-reveal of a CSPRNG seed. | A quantum random source. |
| 6 Batch auction | partial | Sequence 27 settled one fill at price 9. 1 QVUSD moved from `0.0.10015230` to `0.0.10728892`. Both accounts are on this desk. A missing reveal is still `ledgerSubmit: false`. | Homomorphic comparison. A fill between independent accounts. Eliminating front-running. |
| 7 Relay | partial | Account `0.0.11354132` is a 2-of-3. Two keys moved 1 QVUSD back to the operator. | An open relay for later plans. FHE key-switching. |
| 8 Sandbox | partial | Classical Bell, Deutsch, GHZ, and Max-Cut. | A live Qiskit job. A credential. |
| 9 Work escrow | live | Escrow `0.0.11354201` paid 10 QVUSD to `0.0.10728892` after schedule `0.0.11354202` was deleted. Sequence 25. | A second escrow for a new client. |
| 10 Challenger | partial | Vault `0.0.11354662` holds 10000 QVUSD. Sequence 24 is a fault flag with a 16-character leaf, which is not a proof. The bond was not moved. | An automatic slash. A referee contract. |

This is not Rubric and not SEALCOIN. QVUSD is testnet token `0.0.11345194`. It is not a dollar.
