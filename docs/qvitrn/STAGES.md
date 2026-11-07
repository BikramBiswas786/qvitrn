# Ten stages

The code is `src/lib/qvitrn/stages.ts`. The page is `/stages`.

Three limits stay in the code. An ML-DSA-65 signature is 3,309 bytes. The public key is 1,952 bytes. The secret key is 4,032 bytes. A trap circuit's noise does not prove the job ran on hardware. Commit-reveal reduces front-running. It does not eliminate it.

| Stage | Status | What the function does | What it does not do |
| --- | --- | --- | --- |
| 1 Gateway | partial | [Sequence 31](https://hashscan.io/testnet/transaction/0.0.10015230-1794071861-944521508). Payer-signed transfer [0.0.10729772@1794071856.470966729](https://hashscan.io/testnet/transaction/0.0.10729772-1794071856-470966729). Supply and admin keys are 2-of-2. A one-key mint returned `INVALID_SIGNATURE`. The operator key is still an environment variable. | A KMS the server cannot read. A second key held by someone else. |
| 2 Rollup | live | SHA-384 Merkle root. `/rollup` posts one root to topic `0.0.11345042` and appends those leaves to `data/rollup-queue.json` on that machine. | A queue that survives a Netlify restart. That disk is ephemeral. |
| 3 QPU notary | live | Job `dbnipo0ou4as73b4ll9g` completed on `ibm_fez`. 100 shots: 53 on 00, 45 on 11, 2 on 10. [Sequence 28](https://hashscan.io/testnet/topic/0.0.11345042) hashes only the counts. [Sequence 29](https://hashscan.io/testnet/transaction/0.0.10015230-1794070537-544990764) hashes [stage3-binding.json](https://qvitrn.vercel.app/papers/stage3-binding.json). `provesHardware` is false. | A trap check. A proof the chip produced the shots. |
| 4 PQC identity | live | Binds an asset id to a 1,952-byte ML-DSA public key. A 4,032-byte secret key is rejected. | Replacing a Hedera account key. |
| 5 Beacon | live | [Sequence 30](https://hashscan.io/testnet/transaction/0.0.10015230-1794070869-276586767) is drand round 6621327. The hash is rebuilt from the drand HTTP response. The BLS signature is not checked against the group key. `qrng` is false. | A quantum random source. |
| 6 Batch auction | partial | Sequence 27 is the operator fill. Sequence 32 is [0.0.10721162@1794072841.703790333](https://hashscan.io/testnet/transaction/0.0.10721162-1794072841-703790333): that test key sent 1 QVUSD to `0.0.10728892`. The key is on this desk. `0.0.11132244` has not signed. A missing reveal stays `ledgerSubmit: false`. | A transfer signed by a wallet whose key is not on this desk. |
| 7 Relay | partial | Sequence 33. `0.0.10721162` signed [0.0.10721162@1794073606.312286123](https://hashscan.io/testnet/transaction/0.0.10721162-1794073606-312286123). The operator did not sign that transfer. The sender key is still on this desk. | A sender key that is not on this desk. |
| 8 Sandbox | partial | Sequence 22 is the local Bell tape, 500000 ppm on `00` and `11`. Sequence 29 is `ibm_fez`: 53, 45, 2. Different distributions. No credential. | Those two tapes being the same result. |
| 9 Work escrow | partial | Old escrow `0.0.11354201` was paid by this desk. New account [0.0.11356894](https://hashscan.io/testnet/account/0.0.11356894) holds 1 ℏ. Its other key is `0.0.11132244`. An operator-only withdrawal returned `INVALID_SIGNATURE`. Sequence 35. | The old escrow's keys leaving this desk. |
| 10 Challenger | partial | Sequence 34. A full SHA-384 leaf is not in the anchored root. Vault `0.0.11354662` still holds 10000 QVUSD. This desk did not slash itself. | A second signer who is not this desk. |

This is not Rubric and not SEALCOIN. QVUSD is testnet token `0.0.11345194`. It is not a dollar.
