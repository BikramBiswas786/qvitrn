# jobbatch-stark (RISC Zero)

Guest folds SHA-256 Merkle roots of job receipt digests. Host emits a STARK receipt (`pqSound: true`, no Groth16).

```bash
cd jobbatch-merkle && cargo build --release -p host
cp target/release/host ../../scripts/bin/qvitrn-jobbatch-stark
qvitrn-jobbatch-stark prove <leaf32-hex>...
qvitrn-jobbatch-stark verify <receipt.bin>
```
