# Threshold-gated zkML royalty

Release requires **both**:

1. RISC Zero STARK receipt from a guest that runs a tiny integer linear classifier (`scripts/bin/qvitrn-zkml-linear`)
2. A 2-of-3 threshold ML-DSA-65 signature over `q-vitrn/zkml-royalty@1`

`pqSound: true` only when the receipt is STARK-only (no Groth16). Academic desk PoC.

```bash
qvitrn-zkml-linear prove <x0> <w0> ... <bias>
node scripts/zkml-royalty-demo.mjs
node scripts/verify.mjs sequence <n>   # look for q-vitrn/zkml-royalty@1
```
