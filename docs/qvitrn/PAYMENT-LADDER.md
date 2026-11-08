# I1 Dual-parameter payment ladder

Live: `/ladder`, `POST /api/ladder`. Schema `q-vitrn/ladder@1`.

## Mechanism

| Rung | When | Auth | Unlock |
| --- | --- | --- | --- |
| **fast-44** | `amount ≤ thresholdAmount` (default **5** QVUSD) | One ML-DSA-44 signature (noble) | HCS ladder-anchor + ScheduleCreate |
| **value-65** | `amount > thresholdAmount` | 2-of-3 **threshold ML-DSA-65** (CIRCL / Mithril Go PoC) | HCS ladder-anchor + ScheduleCreate (desk ScheduleSign) |

Rung choice and policy hash under `q-vitrn/ladder@1` / `q-vitrn/ladder-policy@1`. Attempts to move a **large** amount with an ML-DSA-44 signature are **refused** (HTTP 403).

App-wide single-signer paths (stamp, guard, job, …) stay **ML-DSA-65**. The 44 rung is ladder-local latency only.

## Security caveat (read this)

Both rungs are Module-LWE / ML-DSA family. **A Module-LWE break kills both rungs.** This ladder is **not** two independent hardness assumptions — it is a latency/ceremony trade-off under the same lattice family. Do not market it as “44 for speed, 65 for quantum safety” as if 44 were classically soft and 65 were a different primitive.

Quorus-style MPC is the research target for the value rung; the shipped CLI is the Threshold-ML-DSA Go PoC (academic, ≤6 parties).

## CLI / demo

```bash
node scripts/ladder-demo.mjs
node scripts/verify.mjs ladder <sequence>
```

Desk-held test keys only. `provesHardware` / `qrng` stay false.


## Additive Falcon cover (2026-11-08)

`authMode` on `/ladder` may be `falcon-512` or `falcon-1024` in addition to `threshold-mldsa` (default) and `hybrid-mldsa65-slh128f`.

- Schema: `q-vitrn/ladder-falcon-cover@1`
- Demo: `node scripts/ladder-falcon-demo.mjs` (desk agent submit)
- Live evidence: HCS seq **114** (512), **115** (1024)
- Honesty: Round-3 Falcon-padded via WASM — **not** FIPS 206 FN-DSA. Does not replace the threshold value rung.
