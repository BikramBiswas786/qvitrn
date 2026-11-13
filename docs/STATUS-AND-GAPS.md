# STATUS-AND-GAPS.md

Generated from the local snapshot committed with `543afe7`. A PASS is only the check named in that row. See `docs/diligence/STATUS-AND-GAPS.md` and `public/evidence/TEST-RESULTS.json` for the machine-readable run.

| Gate | Status | Evidence |
| --- | --- | --- |
| Artifact integrity | PASS | verifyBundle on the synthetic bundle |
| Key continuity | PASS | primary open, one share fails, each pair opens |
| Rotation | PASS | same ciphertext on recipient rotation; compromise uses a new DEK |
| Evidence availability | PASS | bundle carries ciphertext; mirror bytes are not assumed |
| File-exchange handoff | PASS | public cards, pack, and releases crossed as JSON inside one process |
| Separated keygen | PASS | owner received public cards only |
| Action Guard | PASS | secret denied, workflow held, safe path MOCK_STAGED |
| Pilot rehearsal label | PASS | simulated tenant `rehearsal-testnet-local`; paidPilot is false |
| Multi-device ceremony | UNKNOWN | three separately controlled devices have not been witnessed |
| Release readiness | UNKNOWN | no named operator, no signed scope, no independent review |
| Real-world validation | UNKNOWN | no buyer, no paid pilot, no independent review |
| Audit | UNKNOWN | NOT AUDITED |

This is not a paid pilot. Testnet credits are not money. Customer data is not ready.
