# QHT-PQ-1 hybrid token standard

Private to this repository. Import `src/lib/qht-pq/index.mjs`.

A token standard here is the interface and the checks other code must pass. Hybrid means both algorithms are required: ML-DSA-65 and Ed25519 on the intent, ML-KEM-768 and X25519 on the file key. Either family alone is not this standard.

A 32-word phrase hashed with SHA-256 is not an owner key and is not password hardening. Do not reuse a wallet seed. `phraseRejected()` throws on that input.

The chain adapter must set `verifiesPqSignatures` to false unless it actually verifies ML-DSA. The Preview contract does not. The Midnight account that pays the fee is not the token owner.

```bash
node --test src/lib/qht-pq/*.test.mjs
```
