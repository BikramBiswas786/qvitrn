# qvitrn-threshold-mldsa

Local Relayer-TSaaS helper. Depends on [`threshold-ml-dsa` 0.5.1](https://crates.io/crates/threshold-ml-dsa) (Mithril / ePrint 2026/013).

```bash
cargo build --release
cp target/release/qvitrn-threshold-mldsa ../../scripts/bin/
```

Commands: `keygen`, `sign-json`, `verify`. See `docs/qvitrn/THRESHOLD-MLDSA.md`.
