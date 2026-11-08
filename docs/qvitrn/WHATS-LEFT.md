# What's left — Q-VITRN research + build backlog (2026-11-08)

## Built live (desk)
- https://qvitrn.vercel.app/tthreshold · /ladder · /guard · /jobbatch · /attest · /tescrow · /job · /stamp · /custody · /migrate
- Spare: https://qvitrn-desk.vercel.app (same routes)

## Build wave 2026-11-08 (Asia/Calcutta) — additive modes live

| Item | Status | Evidence |
|---|---|---|
| STARK batches n>1 | **live real** seq **113** (supersedes DEV 107) | `pqSound=true`, `devMode=false`, root `c93e025c…` |
| Migrate threshold 2-of-3 | **live** seq 99 | `threshold-2of3-mldsa65` on `/migrate` |
| Custody ML-KEM-768 | **live** custody seq 2 | `mlkem768-sealed` on `/custody` |
| Hybrid cover /tthreshold+/ladder | **live** seq 104–105 | `hybrid-mldsa65-slh128f` authMode |
| Falcon on /stamp | **live** seq 108–111 (+112 resume) | `falcon-512` / `falcon-1024` |
| Falcon on /ladder | **live** seq 114–115 | `ladder-falcon-cover@1` authMode |
| HQC KEM option | **live** seq 103 | `hqc-wrapped` via npm `hqc` WASM |
| Regulated audit /stamp | **live** seq 100–101 | `health-audit` + `finance-audit` |
| PQ accumulator membership | **live** seq 102 | `merkle-sha384` (not Ajtai yet) |
| SP1 prover backend | **intent-only** seq 106 | `sp1-stark`; toolchain absent → pqSound=false |

## Still open — build
1. SP1 guest + toolchain (keep `risc0-stark` default; `sp1-stark` stays selectable intent)
2. Ajtai / libQ PQ accumulator (keep `merkle-sha384`; add Ajtai only as another mode when a usable lib lands)
3. Falcon hybrid wire (Falcon∧SLH or Falcon∧ML-DSA) as yet another stamp/ladder mode
4. ~~settle-mldsa API~~ wired to accept pre-verified receipt summary + HCS anchor
5. More W-items from ORIGINAL-INVENTIONS as needed

## Still open — research (paused per build-only)
1. Quorus Zenodo access · TALUS Rust URL · ePrint deeper · IETF composite · FIPS 206 final

## Selectable-mode rule
Never remove or obsolete an existing mode. ML-DSA-65 remains the default stamp/identity path. Defaults elsewhere unchanged when `mode` is omitted.
