# PQ-sound STARK job-batch proofs (RISC Zero)

Live schema: `q-vitrn/jobbatch-stark@1`. Merkle-only path remains `q-vitrn/jobbatch@1`.

## What ships

- Guest: `native/jobbatch-stark/jobbatch-merkle/methods/guest` folds a SHA-256 Merkle root over N≤64 leaf digests (duplicate-odd last).
- Host CLI: `scripts/bin/qvitrn-jobbatch-stark` (`prove <leaf-hex>...` | `verify <receipt.bin>`).
- `pqSound: true` **only** for STARK-only receipts (no Groth16/BN254 wrap).
- Settle royalties **only if** the native verifier returns ok.
- HCS anchors the journal root / image id (full receipt stays offline — ~240 KB).

## Build (box)

```bash
# needs rustup + rzup (RISC Zero)
cd native/jobbatch-stark/jobbatch-merkle
cargo build --release -p host
cp target/release/host ../../../scripts/bin/qvitrn-jobbatch-stark
```

The ~49 MB binary is gitignored; Vercel cannot prove. Prebuild receipts on the box, verify with the CLI, then settle.

## Offline verify

```bash
scripts/bin/qvitrn-jobbatch-stark verify native/jobbatch-stark/fixtures/demo-receipt.bin
node scripts/verify.mjs jobbatch-stark <sequence>
```

## API

`POST /api/jobbatch` with `op: "settle-stark"` | `"verify-stark"`.

Academic PoC — not production. Guest does **not** yet verify ML-DSA inside the zkVM (Merkle of receipt digests only).


## ML-DSA-verify mode receipts (HCS topic 0.0.11345042)

| Sequence | Kind | Note |
|---|---|---|
| **95** | **DEV_MODE** logic check only | `honesty: risc0-dev-mode-logic-check-not-secure-proof`. **Not** a secure STARK. Superseded by the next real `stark-mldsa-verify` anchor when CPU prove completes. |
| *(next)* | Real STARK | `devMode: false`, `pqSound: true`, no Groth16. Prefer this sequence for W11 / production-shaped demos. |

API/demo outputs for seq 95 must set `devMode: true` and `supersededBy` when a real receipt is anchored.
