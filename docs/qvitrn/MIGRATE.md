# Migration ceremony desk

Schema `q-vitrn/migrate@1`. Page `/migrate`, API `POST /api/migrate`.

Old ECDSA account proves control (secp256k1 signature over the canonical migrate message), binds a new ML-DSA-65 public key (noble signature), and anchors a dual-signed receipt on HCS.

Not a Hedera-native PQ account key upgrade. Desk-held test keys only.

```bash
node scripts/migrate-demo.mjs
node scripts/verify.mjs migrate <sequence>
```
