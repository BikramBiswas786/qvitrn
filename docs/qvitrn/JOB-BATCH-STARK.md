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
| **95** | **DEV_MODE** logic check only | `honesty: risc0-dev-mode-logic-check-not-secure-proof`. **Not** a secure STARK. **Superseded by seq 98.** |
| **98** | **Real STARK** | `devMode: false`, `pqSound: true`, no Groth16. `supersedesSequence: "95"`. Prefer this for W11 / production-shaped demos. rootHex `8814e141…f86d`. |

API/demo outputs for seq 95 must set `devMode: true` and `supersededBy` when a real receipt is anchored.

## n>1 batches (2026-11-08)

Guest accepts `1..=8` ML-DSA-44 signatures. Live desk check:

| Sequence | Kind | Note |
|---|---|---|
| **107** | **DEV_MODE n=2** | Logic/verify path only. `devMode: true`. **Superseded by seq 113.** |
| **113** | **Real STARK n=2** | `devMode: false`, `pqSound: true`, no Groth16. `supersedesSequence: "107"`. rootHex `c93e025c…ee75ad`. Signer: desk-held agentUserA. Prefer this for W11. |

Additive: does not change default `merkle-only` or single-sig real seq 98.

