# Test results

Generated: 2026-11-13T07:04:25.131Z
Runner: node v22.23.3
Command: `node --test src/lib/continuity/envelope.test.mjs src/lib/actionguard/desk.test.mjs src/lib/readiness/snapshot.test.mjs`
Browser-equivalent snapshot steps passed: 31
Failed: 0
Paid pilot: false
Independent devices proven: false
Audit: NOT AUDITED
Customer data: NOT READY FOR REAL CUSTOMER DATA

Node test command that produced the gate logic: 12 tests, 0 failed (envelope, readiness snapshot, action guard desk).

## Gates

- artifact-integrity: PASS. verifyBundle
- key-continuity: PASS. rehearse pairs
- rotation: PASS. rotateRecipient + compromise
- evidence-availability: PASS. bundle carries ciphertext; mirror bytes are not assumed
- real-world-validation: UNKNOWN. no buyer, no paid pilot, no independent review
- profile-artifact-exchange: PASS. two kits opened the synthetic file; one kit failed
- multi-device-ceremony: UNKNOWN. keys were created in one process; three separately controlled devices have not been recorded
- separated-keygen: PASS. each guardian key was generated first; the owner received only public cards
- file-exchange-handoff: PASS. public cards, the public pack, and releases crossed as JSON. Guardian secrets and the owner key stayed on the object that created them.
- action-guard: PASS. seed desk: secret denied, workflow held, safe path MOCK_STAGED, no live provider
- pilot-rehearsal-label: PASS. SIMULATED PILOT — TESTNET CREDITS ARE NOT MONEY — NO CUSTOMER Tenant rehearsal-testnet-local is a local rehearsal id. paidPilot is false.
- release-readiness: UNKNOWN. docs exist in this demo, but there is no named operator, no signed scope, and no independent review
- audit: UNKNOWN. NOT AUDITED. A self-check is not an audit.

## Steps

- primary-open: pass (open)
- one-share: pass (fail)
- pair-1-2: pass (open)
- pair-1-3: pass (open)
- pair-2-3: pass (open)
- rotation-ciphertext-unchanged: pass (unchanged)
- rotated-primary-open: pass (open)
- compromise-new-dek: pass (new-digest)
- legacy-without-wrap: pass (impossible)
- offline-bundle: pass (verify)
- public-pack-has-no-secret: pass (clean)
- profile-one-share: pass (fail)
- profile-pair-1-2: pass (open)
- separated-cards-clean: pass (clean)
- separated-pack-clean: pass (clean)
- separated-primary-open: pass (open)
- separated-one-share: pass (fail)
- separated-pair-1-2: pass (open)
- separated-pair-1-3: pass (open)
- handoff-cards-public: pass (public)
- handoff-owner-key-stays: pass (local)
- handoff-primary-open: pass (open)
- handoff-one-release: pass (fail)
- handoff-pair-1-2: pass (open)
- handoff-pair-2-3: pass (open)
- secret-stays-denied: pass (DENIED)
- workflow-stays-held: pass (HELD)
- agent-self-approval: pass (agent cannot approve itself)
- safe-walk-mock-staged: pass (MOCK_STAGED)
- demo-tag-not-authenticity: pass (demo_consistency_tag)
- no-merged-claim: pass (mock-pr-1)
