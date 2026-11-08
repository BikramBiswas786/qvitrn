# Ajtai / SIS Merkle accumulator (additive)

**Updated:** 2026-11-08 (Asia/Calcutta). Academic desk — not production.

## Mode

| Mode | Theory | Honesty |
|---|---|---|
| `merkle-sha384` **(default)** | SHA-384 Merkle inclusion | Shipped earlier (seq 102) |
| `ajtai-sis-merkle` | Enkom [libQ](https://github.com/Enkom-Tech/libQ) `lib-q-lattice-zkp::sigma::accumulator` — Module-SIS node compression | **DRAFT / RED / param-pending**. Cleartext membership only — **not** ZK Stern. |

## CLI

```bash
scripts/bin/qvitrn-ajtai-acc selftest 4
# → rootDigestHex, seedHex, verifyOk
```

Source: `native/ajtai-acc` (path-dep on `/workspace/libQ`). Apache-2.0.

## HCS

Schema still `q-vitrn/pq-accumulator@1` with `mode: "ajtai-sis-merkle"`.
Live evidence: seq **121**. API: `POST /api/pq-accumulator` `op: "ajtai-commit"`.
