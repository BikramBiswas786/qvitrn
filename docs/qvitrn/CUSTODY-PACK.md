# I3 Custody evidence packs

Live: `/custody`, `POST /api/custody`.

## Topics

| Topic | Role |
| --- | --- |
| `0.0.11345042` | Primary desk topic (commits, thresholds, cross-link) |
| `0.0.11361992` | Custody / auditor topic (`q-vitrn/custody@1` memo) |

## Pack

JSON under `q-vitrn/custody-pack@1` containing:

- policy object
- optional threshold ML-DSA-65 metadata (t, n, roundsRoot, active)
- multi-topic HCS sequence refs
- schedule receipts

`packRoot = SHA-384(canonical pack)` is anchored as `q-vitrn/custody-root@1` on the custody topic and cross-linked on the primary topic.

## Verify

```bash
node scripts/verify.mjs custody <custody-sequence>
node scripts/verify.mjs custody-pack path/to/pack.json [expectedRoot]
# or
POST /api/custody { "op": "verify-pack", "pack": {…}, "expectedRoot": "…" }
```

Re-fetches every listed sequence from the mirror and recomputes the root.
