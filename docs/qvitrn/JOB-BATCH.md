# Batched job receipts (Merkle royalties)

Innovation build from the 2026 research shortlist ("many AI job receipts settled with one proof"). Live routes: `/jobbatch` and `POST /api/jobbatch`.

## What it is

Collect **N** job intent hashes (`q-vitrn/job@1` SHA-384 commitments, each backed by an ML-DSA-65 signature when the job was recorded) into a **sorted-pair SHA-384 Merkle tree** under domain `q-vitrn/jobbatch@1`:

```text
pair = SHA-384( "q-vitrn/jobbatch@1\n" || min(a,b) || "\n" || max(a,b) )
```

Anchor one root on topic `0.0.11345042`. Settle royalties for all N in **one** HTS transfer: **90% worker / 10% data owner** (integer split for decimals-0 QVUSD: `worker = floor(gross * 9 / 10)`, `dataOwner = gross - worker`).

Per-job inclusion proofs are available via `POST /api/jobbatch` `{ "op": "proof", ... }` and `node scripts/verify.mjs jobbatch …`.

## What it is not

**This is a Merkle batch, not a STARK proof.**

A STARK / CAPSS-style proof that compresses many ML-DSA signatures into one succinct argument is listed as next work (see the research Page and papers such as CAPSS / lattice-friendly SNARK lines from 2025–2026). Do not describe this MVP as a STARK, a proof of AI computation, or FHE.

`provesHardware` stays false. `qrng` stays false. The stamp route does not mint.

## API

| op | Purpose |
| --- | --- |
| `preview` | Build tree + 90/10 split; no chain write |
| `settle` | Anchor root + one HTS royalty transfer |
| `proof` | Inclusion proof for one leaf |
| `verify` | Read a jobbatch anchor by topic sequence |

## Stranger check

```bash
node scripts/verify.mjs jobbatch <sequence>
node scripts/verify.mjs jobbatch-proof <root> <leaf> <proof-json-array>
```

## Demo

Five jobs → one root → one settle. Worker and data owner are desk-held test accounts unless an outside payer is named.
