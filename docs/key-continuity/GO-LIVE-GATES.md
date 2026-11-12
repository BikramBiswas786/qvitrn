# Go-live gates

Date: 12 November 2026. Synthetic rehearsal only.

| Gate | Result | Why |
|---|---|---|
| Artifact integrity | See the generated test report | Both demo signatures must verify. A missing or swapped signature fails. |
| Key continuity | See the generated test report | One share fails. Each pair of guardians opens the synthetic file. |
| Rotation | See the generated test report | Same ciphertext on rotation. Compromise uses a new DEK. |
| Evidence availability | PASS for the local bundle only | The bundle carries the ciphertext. Mirror bytes are not assumed. |
| Action Guard | PASS for the mock desk | Secret path stays denied. Workflow stays held until the demo maintainer. Safe path ends MOCK_STAGED. |
| Pilot flow | SIMULATED | Testnet credits are not money. No customer. |
| Release readiness | PARTIAL | Commands below run. There is no independent review. |
| Real-world validation | UNKNOWN | No buyer, no paid pilot, no signed scope. |

Commands:

- node --test src/lib/continuity/envelope.test.mjs
- node --test qvitrn-actionguard/test/core.test.mjs qvitrn-actionguard/test/desk.test.mjs
- node src/lib/continuity/verify-bundle.mjs bundle.json

Do not call this a production launch.
