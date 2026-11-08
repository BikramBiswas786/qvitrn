# jobbatch-mldsa — ML-DSA verify-in-guest (additive mode `stark-mldsa-verify`)

Adapted from [KaspaKii/kaspa-pq-zk-bench](https://github.com/KaspaKii/kaspa-pq-zk-bench) (MIT): RISC Zero guest verifies each **ML-DSA-44** signature, Merkle-folds message digests, emits a STARK receipt. **No Groth16.** `pqSound=true` only without pairing compress.

```bash
cargo build --release -p host
RISC0_DEV_MODE=1 ./target/release/host selftest 2   # logic check
./target/release/host selftest 1                   # real prove (CPU-heavy)
```

W11: ladder mode `rung-policy-w11` gates `value-65` on a verified batch from this guest.
ML-DSA-65 in-guest not enabled yet (cost); keep 65 for app-wide single-signer / threshold paths.
