# Launch audit — 18 November 2026

Label: SIMULATED PILOT — TESTNET CREDITS ARE NOT MONEY — NO CUSTOMER

This is a self-check. It is not an independent audit. It is not clearance for customer files, a paying pilot, or a public production launch.

## What passed in this run

Node test suites, 18 November 2026:

- Action Guard, Midnight epoch, WOTS, KMS wrap, readiness snapshot: 29/29 after one fix.
- Key retrieval and recovery (envelope, acceptance, folio, slip desk, lattice) plus the snapshot: 16/16.
- Readiness walk inside the snapshot: 36 steps passed, 0 failed.

The one failure found and fixed: the readiness drill tried to mock-stage a safe path before the 2-of-3 FROST quorum. The product correctly stopped at CHECKS_PASSED. The drill now collects the quorum, then stages. A classical quorum without the dual post-quantum tag still does not stage.

## Action Guard

| Check | Result |
| --- | --- |
| Secret path, including case and `../` | Denied. A later approval does not override it. |
| Workflow path | Held until a named non-agent maintainer. |
| Agent approves itself | Refused. |
| One changed byte | Approval and check no longer match. |
| Safe path | MOCK_STAGED only after approval, a matching check, 2-of-3 FROST, and ML-DSA-87 + SLH-DSA dual tag. |
| Live GitHub write | Not done. No pull request, merge, or commit. |

## Key retrieval

| Check | Result |
| --- | --- |
| Owner key opens the synthetic file | Pass |
| One guardian share | Fails closed |
| Each pair of three guardians | Opens |
| Rotation | Ciphertext unchanged. New wrap only. |
| Compromise | New data-encryption key. A rewrap is not treated as enough. |
| Lost legacy file | Stays closed |
| Separated keygen | Guardians are created first. The owner receives public cards only. |
| Three phones held by three people | Not proven. One process. |

## Gates that stay open

- real-world-validation: UNKNOWN. No buyer, no paid pilot, no independent review.
- multi-device-ceremony: UNKNOWN.
- release-readiness: UNKNOWN. No named operator, no signed scope.
- audit: UNKNOWN. NOT AUDITED.

## Midnight commitment added this session

- Contract `6847a6bf312f1eb46d07f0bc8277b3426949390170b0efa2d2bc1913fa9a0e17`
- Stored SHA-256 `6703ccf7091af2fe3a09b8b7e27811ba14edc8b17e930571f685e7654fe66a2b` matched the statement.
- Deploy tx id `00fe3871fe45bd2f68e17e3c1d2599a1493926f48b061714d213c60ae4cddcffa9`
- Commit call tx id `00fd71fd988f31405017954b3e09538d89f5f0ed345b0cb735333b20c93f3d0e0d`
- Call tx hash `8869231d9c2a568199a3b775b0e2c7ad320d2cdacc8216ebbbb4309c876caf32` at block 163610
- Compact stores the hash. It does not verify ML-DSA.

## What this is ready for

Ready as a labeled testnet diligence packet: a reviewer can re-run the suites, open the Hedera mirror, the Starknet Sepolia token, and the Midnight commitment.

Not ready as an unqualified public launch, a seed-grant claim of "100% production", or a place to put customer files.
