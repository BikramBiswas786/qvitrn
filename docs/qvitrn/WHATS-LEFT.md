# What's left — Q-VITRN build backlog (2026-11-08)

## Built live (desk)
- https://qvitrn.vercel.app — spare https://qvitrn-desk.vercel.app

## Build wave complete (additive modes)

| Item | Status | Evidence |
|---|---|---|
| STARK n>1 real | **live** | seq **113** (supersedes DEV 107) |
| Falcon stamp 512/1024 | **live** | seq 108–112 |
| Falcon ladder covers | **live** | seq 114–116 |
| Falcon hybrid stamp+ladder | **live** | seq **117–120**, live API **123** |
| Ajtai/SIS accumulator | **live** | seq **121** (`ajtai-sis-merkle` beside merkle-sha384) |
| SP1 prover backend | **live real** | seq **122** (core STARK, `pqSound=true`, supersedes intent 106) |

## Still open (optional later)
1. SP1 compressed (vs core) receipts if memory allows; Groth16/Plonk wraps stay non-pqSound
2. Ajtai ZK Stern membership (libQ DRAFT) — cleartext path only today
3. FIPS 206 FN-DSA when NIST finalizes (replace/augment Round-3 Falcon)
4. More W-items from ORIGINAL-INVENTIONS as needed

## Rules
Additive modes only. ML-DSA-65 / merkle-only / risc0-stark / threshold-mldsa defaults unchanged. Desk wallets + `signerType`. Mirror wins. No keys in repo.
