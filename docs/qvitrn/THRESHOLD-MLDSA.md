# True threshold ML-DSA (Relayer-TSaaS)

Live: `/tthreshold`, `POST /api/tthreshold`.

## Levels

| Level | Helper | Noble verify | Notes |
| --- | --- | --- | --- |
| **ML-DSA-65** (default) | `qvitrn-threshold-mldsa-go` | `ml_dsa65.verify` | Threshold-ML-DSA Go PoC (ePrint 2026/013) |
| ML-DSA-44 | Go CLI **or** Rust `qvitrn-threshold-mldsa` | `ml_dsa44.verify` | Both supported |
| ML-DSA-87 | Go CLI | `ml_dsa87.verify` | Supported in Go PoC |

**Unchanged:** all single-signer app paths (stamp, guard, job, tescrow multi-sig) stay **ML-DSA-65**.

## Blockers (other libraries)

- **Quorus** Zenodo `10.5281/zenodo.17888654`: `access_right=restricted` — cannot download.
- **TALUS** Rust: NIST writeup claims public Apache-2.0 repo; GitHub search (luxfi/pulsar, Codebat, MagicalLeo) returned 404 / no crates.io package at build time.

## CLI

```bash
cd native/threshold-mldsa-go-cli && go build -o ../../scripts/bin/qvitrn-threshold-mldsa-go .
qvitrn-threshold-mldsa-go keygen --level 65 --t 2 --n 3
# sign-json stdin: { level, pkHex, shareHex[], active, messageHex }
```

Academic PoC — not production. `provesHardware` / `qrng` stay false.
