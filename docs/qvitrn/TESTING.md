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
| 27 | Uniform-price fill. Price 9. 1 QVUSD. `0.0.10015230` to `0.0.10728892`. Same desk. |
| 26 | Bond vault `0.0.11354662`. 10000 QVUSD. Not slashed. |

IBM, same day:

| Job | Status |
| --- | --- |
| `dbnhnloqtr0c73ad3vdg` | Failed. Error 1517. The circuit was not transpiled. |
| `dbnipo0ou4as73b4ll9g` | Transpiled Bell on `ibm_fez`. Counts are null until IBM returns them. |
| `dbnj1fs4148s73914em0` | Duplicate Bell. Cancelled while queued. |

Re-check the second job from this machine:

```
IBM_QUANTUM_API_KEY=... node scripts/poll-ibm-job.mjs dbnipo0ou4as73b4ll9g
```

The script calls `https://quantum.cloud.ibm.com`. If counts are null it prints `anchor: null` and does not submit. A completed count array still has `provesHardware: false` until someone reviews the payload and submits it. Do not write sequence 27 before that.

The 10,000 QVUSD in `0.0.11354662` stays there. A missing IBM count is not an omitted leaf.
