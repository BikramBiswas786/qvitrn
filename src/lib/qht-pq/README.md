# QHT-PQ inside Q-VITRN

Private. This is the hybrid post-quantum token library for this repository. Do not copy it to a public repo.

Import from `src/lib/qht-pq/index.mjs`.

- Owner key is ML-DSA-65. Institutional transfers also require Ed25519 over the same intent. One signature alone is rejected.
- Artifact bytes are sealed with ML-KEM-768, X25519, and AES-256-GCM. The file stays off the ledger.
- Recovery is two of three guardians plus a timelock. One guardian cannot rotate the owner.
- `previewWitness(publicKey)` is the 32-byte value the deployed Preview contract stores. Change `PREVIEW_WITNESS_DOMAIN` for another app. A phrase is not an input.

```bash
node --test src/lib/qht-pq/*.test.mjs
```

The older phrase witness in `src/lib/midnight/qht.mjs` is the Preview contract helper. It is not this owner key.
