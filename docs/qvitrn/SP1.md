# SP1 prover backend (additive)

**Updated:** 2026-11-08 (Asia/Calcutta). Academic desk — not production.

| Mode | Theory | Honesty |
|---|---|---|
| `risc0-stark` **(default)** | Shipped Kaspa-style ML-DSA guest | Unchanged |
| `sp1-stark` | Succinct SP1 zkVM — **core** (or compressed) STARK | `pqSound=true` only without Groth16/Plonk wrap |

## Desk path

```bash
# needs sp1up toolchain + protoc
cd native/jobbatch-sp1/script
cargo run --release --bin fibonacci -- --prove --n 5 --out /tmp/qvitrn-sp1-prove.json
node scripts/sp1-prove-demo.mjs
```

Guest today: fibonacci PoC (template). Journal digests + proof digest anchored on HCS (`q-vitrn/prover-backend@1`).
Live: seq **122** supersedes intent-only seq **106**.
