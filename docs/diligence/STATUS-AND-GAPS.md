# Status and gaps

Generated from the snapshot at 2026-11-13T07:04:25.131Z. A PASS is only the check named in that row. Counts are from this run: 31 passed, 0 failed. Runner: node v22.23.3.

- artifact-integrity: **PASS**. verifyBundle
- key-continuity: **PASS**. rehearse pairs
- rotation: **PASS**. rotateRecipient + compromise
- evidence-availability: **PASS**. bundle carries ciphertext; mirror bytes are not assumed
- real-world-validation: **UNKNOWN**. no buyer, no paid pilot, no independent review
- profile-artifact-exchange: **PASS**. two kits opened the synthetic file; one kit failed
- multi-device-ceremony: **UNKNOWN**. keys were created in one process; three separately controlled devices have not been recorded
- separated-keygen: **PASS**. each guardian key was generated first; the owner received only public cards
- file-exchange-handoff: **PASS**. public cards, the public pack, and releases crossed as JSON. Guardian secrets and the owner key stayed on the object that created them.
- action-guard: **PASS**. seed desk: secret denied, workflow held, safe path MOCK_STAGED, no live provider
- pilot-rehearsal-label: **PASS**. SIMULATED PILOT — TESTNET CREDITS ARE NOT MONEY — NO CUSTOMER Tenant rehearsal-testnet-local is a local rehearsal id. paidPilot is false.
- release-readiness: **UNKNOWN**. docs exist in this demo, but there is no named operator, no signed scope, and no independent review
- audit: **UNKNOWN**. NOT AUDITED. A self-check is not an audit.

The file-exchange handoff passed inside one process. That in-browser snapshot still leaves multi-device-ceremony UNKNOWN, because one tab is not separate processes.

A later run of five persistent browser profiles is recorded in `public/evidence/THREE-PROFILE-GATES.json`. That record marks the three-process ceremony PASS: separate storage, public files only, two releases open the file, one release does not. It is one machine, not three phones held by three people. Audit stays UNKNOWN. Paid pilot stays UNKNOWN. This is not clearance for customer files.
