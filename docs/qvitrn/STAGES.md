# Ten stages

The code is `src/lib/qvitrn/stages.ts`. The page is `/stages`.

| Stage | Status | What the function does | What it does not do |
| --- | --- | --- | --- |
| 1 Gateway | partial | Token bucket. ML-DSA check on a transfer message. | Hardware key module. User-signed HBAR transfer. |
| 2 Rollup | live | SHA-384 Merkle root. `/rollup` posts one root to topic `0.0.11345042`. | A durable queue across server restarts. |
| 3 QPU notary | refused | Parses a small OpenQASM subset and hashes a declared result. | A call to IBM, D-Wave, Braket, or Azure. Proof of hardware. |
| 4 PQC identity | live | Binds an asset id to an ML-DSA-65 public key. | Replacing a Hedera account key. |
| 5 Entropy | refused | Commit-reveal of a CSPRNG seed. | A quantum random source. |
| 6 Batch auction | partial | Commit-reveal uniform-price call auction (`/api/auction`). Non-revealers get a Stage 7 forfeiture plan (dry-run). `privacyModel: commit-reveal`. | Homomorphic / Paillier comparison. Ciphertext price matching. Live ledger forfeiture. |
| 7 Relay | partial | Holds a transfer until two signatures are present. | A Hedera transaction. |
| 8 Sandbox | partial | Classical Bell, Deutsch, GHZ, and Max-Cut. | Qiskit. A credential. |
| 9 Work escrow | partial | Book entry that releases or refunds on a deadline. | An on-chain allowance. |
| 10 Challenger | refused | Compares two hashes and marks a mismatch. | Stake or slashing. |

This is not Rubric and not SEALCOIN. QVUSD is testnet token `0.0.11345194`. It is not a dollar.
