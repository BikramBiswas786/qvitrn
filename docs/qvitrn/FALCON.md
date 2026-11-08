# Falcon / FN-DSA mode (additive)

**Updated:** 2026-11-08 (Asia/Calcutta). Academic desk — not production.

## Honesty

| Item | Fact |
|---|---|
| What shipped | NIST Round-3 **Falcon-padded-512** and **Falcon-padded-1024** from [PQClean](https://github.com/PQClean/PQClean) `clean` (constant-time, portable), compiled to WebAssembly (`packages/falcon-wasm`). |
| What this is **not** | Final **FIPS 206 FN-DSA**. As of Nov 2026 the FN-DSA standard was unpublished/draft. When NIST publishes FIPS 206, encodings or APIs may differ — this package must be re-checked and updated. |
| License | Falcon Project MIT (PQClean vendor) + Q-VITRN packaging MIT. |
| Default stamp mode | Still **`mldsa65`**. Falcon modes are extra choices. |

## Sizes (PQClean Falcon-padded)

| Level | Public key | Secret key | Signature (padded, fixed) |
|---|---:|---:|---:|
| Falcon-512 | 897 | 1281 | **666** |
| Falcon-1024 | 1793 | 2305 | **1280** |

## Package

- Path: `packages/falcon-wasm`
- API: `loadFalcon()` → `{ keygen, sign, verify, nistKatInit, useSystemRng }`
- Tests: PQClean NIST KAT replay (`.rsp` SHA-256 matches `META.yml`) + round-trip + tamper checks
- Rebuild WASM: `cd packages/falcon-wasm && npm run build:wasm` (needs emscripten)
- Prebuilt `dist/falcon.wasm` is committed so Vercel does not need `emcc`

## App integration

| Surface | Behavior |
|---|---|
| `/stamp` mode picker | `falcon-512`, `falcon-1024` added beside `mldsa65` and `hybrid-mldsa65-slh128f` |
| `/api/falcon-stamp` | Server-side WASM verify; `action: "desk-stamp"` does ephemeral desk keygen+sign+verify+HCS anchor (sk never returned); `verify-anchor` accepts client pk/sig |
| HCS note | `v: "q-vitrn/falcon-stamp@1"` with `falconRoot` = SHA-384(pk ‖ sig), message/pk/sig digests only |

## KAT status

See package test output. Both padded-512 and padded-1024 KAT `.rsp` files match PQClean `META.yml` `nistkat-sha256`.

## Caveats

1. **Not FIPS 206** until that document is final and this code is updated.
2. Desk stamp uses **ephemeral** keys held only for that request (demo). Do not treat as durable identity.
3. Falcon-1024 needs a large WASM stack (build uses 8 MiB); keep that when rebuilding.
4. Browser can load `/falcon.wasm` + `/falcon-wasm-factory.js`; stamp UI currently prefers the server desk path for reliability on Vercel.


## Ladder cover (additive)

| Surface | Behavior |
|---|---|
| `/ladder` authMode | `falcon-512`, `falcon-1024` beside `threshold-mldsa` (default) and `hybrid-mldsa65-slh128f` |
| `/api/ladder` | `op: "falcon-cover"` — ephemeral desk Falcon keygen+sign+verify+HCS note |
| HCS | `q-vitrn/ladder-falcon-cover@1` (seqs **114** / **115** on 2026-11-08) |
| Demo | `node scripts/ladder-falcon-demo.mjs` (desk agentUserA submit) |

Does **not** replace the threshold value rung. Round-3 Falcon-padded only — not FIPS 206.


## Falcon hybrid modes (additive)

| Mode | Second leg | Surfaces |
|---|---|---|
| `hybrid-falcon512-slh128f` | SLH-DSA-SHA2-128f | `/stamp`, `/ladder` (`page=ladder`) |
| `hybrid-falcon512-mldsa65` | ML-DSA-65 | same |

API: `POST /api/falcon-hybrid-stamp`. Schema `q-vitrn/falcon-hybrid-stamp@1` or `q-vitrn/ladder-falcon-hybrid-cover@1`.
Demo: `node scripts/falcon-hybrid-demo.mjs`. Live seqs **117–120** (2026-11-08).
Both legs must verify. Round-3 Falcon — **not** FIPS 206. Default remains `mldsa65`.
