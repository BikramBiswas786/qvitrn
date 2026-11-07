# Testnet log

Topic `0.0.11345042`. Token `0.0.11345194`. Network: Hedera testnet. This is not mainnet.

Checked 2026-11-07. The latest message on the topic is sequence 26. Sequence 27 does not exist.

| Sequence | What was written |
| --- | --- |
| 15 | Stage 1 allowlist. Payee `0.0.11132244`. `kms` is false. |
| 16 | Stage 2 Merkle root. |
| 17 | Stage 3 local statevector. `provesHardware` is false. This is not an IBM result. |
| 18 | Stage 4. An ML-DSA-65 signature verified. The signature bytes are not the message. |
| 19 | Stage 5. Source `csprng`. ANU returned 403. |
| 20 | Stage 6 hash of a revealed bid and ask. Not the later batch auction. |
| 21 | Stage 7. Escrow `0.0.11354132`. 2-of-3 release success. |
| 22 | Stage 8 Bell simulator. 500000 ppm on 00 and on 11. No credential. |
| 23 | An earlier Stage 9 schedule, `0.0.11354134`. |
| 24 | Stage 10 fault marked. `slash` is false. |
| 25 | Early release. Escrow `0.0.11354201`. Schedule `0.0.11354202` deleted. 10 QVUSD to `0.0.10728892`. |
| 26 | Bond vault `0.0.11354662`. 10000 QVUSD. Not slashed. |
| 27 | Topic note for the fill. The token move is `0.0.10015230@1794060935.064621963`, 1 QVUSD, `0.0.10015230` to `0.0.10728892`. |
| 28 | Counts-only hash for `dbnipo0ou4as73b4ll9g`. 53 on 00, 45 on 11, 2 on 10. Left unchanged. |
| 29 | Binding hash of `public/papers/stage3-binding.json`. `provesHardware` is false. |
| 30 | drand round 6621327. SHA-384 of `public/papers/stage5-beacon.json`. `qrng` is false. |
| 31 | Payer-signed transfer of 1 QVUSD, `0.0.10729772` to `0.0.10728892`. Not a mint. Supply key is 2-of-2. One-key mint was `INVALID_SIGNATURE`. `kms` is false. |
| 32 | Desk test. `0.0.10721162` signed 1 QVUSD to `0.0.10728892`. Not the external wallet `0.0.11132244`. |
| 33 | Relay submit. Frozen transfer signed by `0.0.10721162`, not by the operator. |
| 34 | Omitted SHA-384 leaf. Not in the root. Bond not moved. |
| 35 | Account `0.0.11356894`. 2-of-2 with `0.0.11132244`. Operator-only withdrawal was `INVALID_SIGNATURE`. |
| 36 | `0.0.11132244` sent 1 QVUSD. Both keys then emptied the 1 ℏ cage. The phrase was supplied to this desk. |

IBM, same day:

| Job | Status |
| --- | --- |
| `dbnhnloqtr0c73ad3vdg` | Failed. Error 1517. The circuit was not transpiled. |
| `dbnipo0ou4as73b4ll9g` | Completed on `ibm_fez`. 100 shots. Sequence 28. |
| `dbnj1fs4148s73914em0` | Duplicate Bell. Cancelled while queued. |

Re-check the second job from this machine:

```
IBM_QUANTUM_API_KEY=... node scripts/poll-ibm-job.mjs dbnipo0ou4as73b4ll9g
```

The poll script does not submit. Sequence 28 is already the SHA-384 of the decoded shots. `provesHardware` is false. The 10,000 QVUSD in `0.0.11354662` stays there.
