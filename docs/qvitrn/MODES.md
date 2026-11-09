# Q-VITRN feature modes (additive)

**Rule:** never make an existing mode obsolete. Each new approach is an **additional** user-selectable mode. APIs take a `mode` string; pages expose a mode selector. The **old default still works** when `mode` is omitted.

Updated: 2026-11-08 (Asia/Calcutta). Academic desk — not production. Falcon hybrids, Ajtai accumulator, SP1 compressed STARK.

---

## Seal (`/seal`, `/verify`, `/api/seal`, `tools/verify.mjs`): the product

| Mode | Theory | When to choose |
|---|---|---|
| `ML-DSA-65` **(the only profile)** | q-vitrn/seal@1 (`SEAL-SPEC.md`): leaf = SHA-384 over `q-vitrn/seal@1`, the file length and every byte; leaf list stores u64be(length) or leaf; RFC 9162 root over those entries; one ML-DSA-65 signature per batch; key announced first on the witness topic; signature chunks and leaf list there; one commitment under 1,024 bytes on `0.0.11345042`. New seals use `0.0.11384804` (no admin key). Earlier seals on `0.0.11381220` still verify. NIST category 3. | Every batch. National-security work expects ML-DSA-87; Q-VITRN is not bidding that work and does not offer an 87 seal. |

API: `POST /api/seal` `{op:"precheck"|"seal", payer, leaves:[{length, leaf}], root?, publicKeyHex, signatureHex, announcement?, spend? | payment?}`. Price 1 QVUSD of test credit per batch of up to 4096 files. `spend` pays inside the seal request, checked before any charge, and precheck is still free. A batch whose witness needs more time answers `step: "continue"`; send the same body with `payment: {authHash}` to go on. One root and one signature throughout. A payment is used once, and a refusal after payment is refunded once. Verification is mirror-only (`/verify` in the browser, `node tools/verify.mjs <mirror-url> <sequence>`). The older stamp (`q-vitrn/anchor@1`, `/stamp`) is unchanged; verify.mjs reports it as `NOT_A_SEAL`.

---

## Job batch (`/jobbatch`, `/api/jobbatch`, STARK variants)

| Mode | Theory | When to choose |
|---|---|---|
| `merkle-only` **(default)** | SHA-256/SHA-384 Merkle fold of job receipt digests; HCS anchor; no zkVM. | Fast desk release; no prover dependency. |
| `stark-digest` | RISC Zero STARK over Merkle fold of digests only (no sig verify in guest). `pqSound=true` only without Groth16. | Need a STARK receipt that the digests were folded correctly. |
| `stark-mldsa-verify` | RISC Zero guest verifies each **ML-DSA-44** (Kaspa MIT pattern; try 65 if feasible) then Merkle-folds. STARK-only. W11: unlocks ladder `value-65` when this mode’s receipt verifies. | Need proof that signatures under job PKs verified inside the guest. |

API: `mode?: "merkle-only" \| "stark-digest" \| "stark-mldsa-verify"`. Default `merkle-only`.

---

## Guard bond slash (`/guard`, `/api/guard`)

| Mode | Theory | When to choose |
|---|---|---|
| `operator` | Operator alone schedules the slash (desk override). | Emergency desk recovery; not the security story. |
| `bond-2of2` **(default)** | Existing 2-of-2 ECDSA schedule (operator + challenger) after early-reveal / equivocation evidence. | Standard I2 economic deterrent. |
| `threshold-2of3-mldsa65` (W12) | App-layer **2-of-3 threshold ML-DSA-65** must verify over the slash canonical **before** the Hedera schedule moves QVUSD. | Want PQ threshold authorization on slash; still uses ECDSA for L1 keys. |

API: `mode` on `bond-slash` / `bond-slash-threshold`. Omitting `mode` keeps `bond-2of2` behavior.

---

## Escrow

| Mode | Theory | When to choose |
|---|---|---|
| `tescrow-multisig` **(default)** | Independent multi-signature escrow (per-party ML-DSA / ECDSA quorum). | Interop with stock verifies; simple threat model. |
| `true-threshold` | One FIPS-204 signature from T-of-N shares (Threshold-ML-DSA Go / CIRCL). | Relayer-TSaaS path; stock ML-DSA-65 verify of one sig. |

---

## Payment ladder (`/ladder`, `/api/ladder`)

| Mode | Theory | When to choose |
|---|---|---|
| `rung-policy` **(default)** | Amount ≤ threshold → `fast-44`; above → `value-65` threshold. No STARK gate. | Original I1 ladder. |
| `rung-policy-w11` | Same rungs, but **`value-65` additionally requires** a verified `stark-mldsa-verify` (or compatible) batch proof (`mldsaBatchProof`). | When W11 is enabled: proven batch unlocks the 65 value rung. |

API: `mode?: "rung-policy" \| "rung-policy-w11"`. Default `rung-policy` (old behavior: no STARK required).

---

## Royalty release

| Mode | Theory | When to choose |
|---|---|---|
| `plain` **(default)** | Quote + transfer / schedule without a proof or checkpoint. | Simple desk payout. |
| `proof-gated` | zkML / STARK (or threshold) proof required before release. | Payment-gated inference royalty. |
| `checkpoint-gated` (W13) | HCS epoch checkpoint (ML-DSA-65) must exist; then tiny royalty pays. Prototype — no TVL. | Research path tying royalties to checkpoint cadence. |

---

## Randomness / auction

| Mode | Theory | When to choose |
|---|---|---|
| `drand` **(default)** | Existing Stage-6 / auction path keyed off drand (and commit-reveal). | Standard auction. |
| `dual-path` (I4 `/auction2`) | drand **plus** optional certified-randomness slot (`qrng=false` unless a real certified source is wired) **plus** PQ seed-commit = SHA-384(ML-DSA-65 sig) — **not** a formal VRF — mixed into commit-reveal winner draw. | When you want an explicit dual-path seed story with honest non-VRF labeling. |

API `/api/auction2`: dual-path only. `/api/auction` remains the drand/commit-reveal default.

---

## Bridge

| Mode | Theory | When to choose |
|---|---|---|
| `attest` **(default)** | `/attest` PQ attestation of a foreign header digest. | Light-client style anchor. |
| `optimistic-fraud` (I5) | Claim → challenge window → conflicting header + ML-DSA-65 wins tiny bond. Prototype — no TVL. | Research optimistic bridge fraud demo on testnet. |

---

## Honesty

All modes are academic desk PoCs. Desk-held test keys only. Protected IDs untouched. `pqSound=true` only for STARK receipts with **no** Groth16/BN254 compress.


---

## Stamp / identity signing (`/stamp`, `/api/hybrid-stamp`)

| Mode | Theory | When to choose |
|---|---|---|
| `mldsa65` **(default)** | Single ML-DSA-65 over the job/stamp message. | Standard Q-VITRN stamp path. |
| `hybrid-mldsa65-slh128f` | Same message signed by **both** ML-DSA-65 and SLH-DSA-SHA2-128f; both must verify (dual assumption / HashSign-style). Compact HCS note stores `hybridRoot`. | Want hash-based + lattice coverage without dropping ML-DSA-65. |
| `falcon-512` | Round-3 **Falcon-padded-512** (PQClean clean → WASM). Server verify + desk ephemeral key. **Not FIPS 206 FN-DSA.** See `FALCON.md`. | Want Falcon as an alternate lattice signature choice. |
| `falcon-1024` | Round-3 **Falcon-padded-1024** (same package). | Higher Falcon security level. |
| `hybrid-falcon512-slh128f` | Falcon-512 **and** SLH-DSA-SHA2-128f over the same message; both must verify. | Dual assumption: lattice + hash-based. |
| `hybrid-falcon512-mldsa65` | Falcon-512 **and** ML-DSA-65 over the same message; both must verify. | Dual lattice families (NTRU-ish Falcon + Module-LWE). |

---

## Job payload (`/job`, `/api/kem-payload`)

| Mode | Theory | When to choose |
|---|---|---|
| `plaintext-hash` **(default)** | Only SHA-384 of prompt/model/output on HCS. | Public or already-encrypted off-chain payloads. |
| `mlkem768-wrapped` | ML-KEM-768 encapsulates AES-256-GCM key; ciphertext + kem CT stay off HCS except digests. | Confidential job text with PQ KEM wrap for a recipient. |

Falcon Round-3 padded is now selectable on `/stamp` via `@qvitrn/falcon-wasm` (see `FALCON.md`). Still **not** final FIPS 206 FN-DSA.

---

## Migrate (`/migrate`)

| Mode | Theory | When to choose |
|---|---|---|
| `ecdsa-mldsa65` **(default)** | Old ECDSA proves control; single ML-DSA-65 binds the new key. | Standard ceremony. |
| `threshold-2of3-mldsa65` | Same ECDSA control, but bind authorized by **2-of-3 threshold ML-DSA-65**. | Relayer / multi-clerk migration. |

---

## Custody packs (`/custody`)

| Mode | Theory | When to choose |
|---|---|---|
| `plain-root` **(default)** | SHA-384 pack root on custody topic. | Open auditor packs. |
| `mlkem768-sealed` | Pack JSON sealed to auditor via ML-KEM-768 + AES-GCM; HCS stores digests. | Confidential auditor delivery. |

---

## T-threshold / Ladder auth cover

| Mode | Theory | When to choose |
|---|---|---|
| `threshold-mldsa` **(default)** | Stock threshold ML-DSA path. | Standard. |
| `hybrid-mldsa65-slh128f` | Extra SLH-DSA-SHA2-128f cover over the same domain (dual assumption). | Want hash-based cover beside lattice threshold. |
| `falcon-512` (/ladder) | Round-3 Falcon-padded-512 cover note (`q-vitrn/ladder-falcon-cover@1`). **Not FIPS 206.** | Want Falcon as an additive ladder auth cover. |
| `falcon-1024` (/ladder) | Round-3 Falcon-padded-1024 cover. | Higher Falcon level on ladder. |
| `hybrid-falcon512-slh128f` (/ladder) | Falcon∧SLH cover note (`ladder-falcon-hybrid-cover@1`). | Dual assumption on ladder. |
| `hybrid-falcon512-mldsa65` (/ladder) | Falcon∧ML-DSA-65 cover. | Dual lattice on ladder. |

API: `POST /api/ladder` `op: "falcon-cover"`; hybrids via `/api/falcon-hybrid-stamp` with `page:"ladder"` with `mode: "falcon-512"|"falcon-1024"`. Default `threshold-mldsa` unchanged.

---

## Stamp record schema

| Mode | Theory | When to choose |
|---|---|---|
| `document` **(default)** | Existing document stamp job. | General. |
| `health-audit` | Digest-only health audit record (no PHI on HCS). | Regulated health desk demos. |
| `finance-audit` | Digest-only finance/KYC-style audit record. | Regulated finance desk demos. |

---

## Job KEM (extended)

| Mode | Theory | When to choose |
|---|---|---|
| `plaintext-hash` **(default)** | Digests only. | Public jobs. |
| `mlkem768-wrapped` | ML-KEM-768 + AES-GCM. | NIST KEM. |
| `hqc-wrapped` | HQC (WASM) + AES-GCM. | Code-based KEM experiment. |

---

## PQ accumulator (`/api/pq-accumulator`)

| Mode | Theory | When to choose |
|---|---|---|
| `merkle-sha384` **(default)** | Hash-based Merkle membership (PQ-friendly). | Attest set membership prototypes. |
| `ajtai-sis-merkle` | Enkom libQ Ajtai/SIS Merkle tree (cleartext membership). **DRAFT/RED/param-pending** — not ZK. | Algebraic Module-SIS path beside hash Merkle. |

---

## Prover backend (`/jobbatch`)

| Mode | Theory | When to choose |
|---|---|---|
| `risc0-stark` **(default)** | Shipped Kaspa-style guest. | Production-shaped desk proofs. |
| `sp1-stark` | Succinct SP1 **core/compressed STARK** guest (desk fibonacci PoC guest). `pqSound=true` only without Groth16/Plonk wrap. | Alternate zkVM beside risc0-stark. |

Jobbatch `stark-mldsa-verify` supports **n>1** (guest 1..=8). Prefer real (non-DEV_MODE) receipts.

## Changes 9 Nov 2026

- **HashPack dropped.** The HashPack wallet connector could not connect from the Vercel deployment, so it was removed. MetaMask (Hedera testnet EVM) and a pasted `0.0.x` account id are the wallet paths. Nothing else changed; no mode was removed.
- **HQC job payload works on Vercel.** The `hqc` package is an Emscripten CommonJS build that calls `require` and reads `__dirname`. The serverless ES module runtime has neither, which caused "require is not defined". `hqc-kem.ts` now sets `globalThis.require` (from `createRequire`) and `__dirname` before loading it. ML-KEM-768 stays the default; HQC is still additive. Live run: topic seq 239.
- **SegWit witness limits.** Writes need a one-time desk nonce (HMAC, 10 minutes, single use) that is part of the ECDSA-signed line `q-vitrn/segwit@1 / account / sha384 / nonce`. Message up to 512 characters, at most 6 chunks, request body up to 16 KiB, 3 writes per IP per hour, 12 writes per day for the whole desk (counted on the mirror). Paid `?file=` reads: only file ids that a topic message names, at most 64 KiB and 0.1 ℏ per query, 10 per IP per hour, 60 paid reads per hour for the desk, results cached for an hour. Limit counters use Vercel Runtime Cache with a memory fallback. Per-IP limits can be dodged by changing IPs; the global caps are the real bound.
- **ServicePass desk gate (`/start`).** Before returning claim calldata the server verifies the ML-DSA-65 signature off-chain, refuses an address that already claimed, and allows 2 claims per IP per day and 15 per day for the desk. The v1 contract `0.0.11377253` was not changed: it does **not** verify ML-DSA on-chain and accepts any non-zero hash, so anyone calling it directly skips the gate. On-chain sybil protection needs a new contract (for example a V2 that checks an operator ECDSA attestation with `ecrecover`); it would be deployed next to v1, not instead of it.
- **Lattice cage copy.** `/cage` no longer says "post-quantum vault". It says what it is: a no-admin contract with one pre-sealed exit. The ML-DSA-65 check is off-chain.
- **Public file keys are kept by default.** Stamps used to delete the file key on every public HFS file so it could never change. That made files impossible to fix or clean up, and it did not add privacy: the mirror never serves file contents either way (they are read with a paid FileContentsQuery). Freezing is now opt-in with `QVITRN_FREEZE_PUBLIC_FILES=1`, runs best effort, and can never fail a stamp. The topic message keeps the SHA-384 of the file contents, so a changed file can be detected.
