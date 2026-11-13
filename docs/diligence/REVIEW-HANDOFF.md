# Review handoff

This is not a review. No reviewer has been assigned, and no engagement has been accepted. Gate 1 is not started.

Repository: BikramBiswas786/qvitrn
Revision: f1a582a1fe4aef6d1a5e9e444af233416d80b3ef

These four files are the scope. SHA-256 is of the file bytes at that revision.

| File | Bytes | SHA-256 |
|---|---:|---|
| src/lib/qvitrn/vault-core.mjs | 21741 | fd8493e2dcc21d8a9b5e8e842dcbaaaa30ba99450b6bc72ed76a2ef3a1bf778d |
| src/lib/qvitrn/vault-pay.mjs | 10881 | 6314d2796f30444212eb5cbf13130bbd980801ee0504525746ab3f1d0584d06a |
| docs/qvitrn/SEAL-SPEC.md | 5657 | 3fad6aadf68c0f1f0caa3d7d525f6ea86e225be811f1641b37b8f16cba8128f1 |
| tools/verify.mjs | 19714 | cd70a644708a0fdb6fa1b23647b504b336bce54d9846a685b9d8b051b63b9c98 |

`tools/verify.mjs` is the seal verifier named by the spec. `scripts/verify.mjs` is a different file and is not in this set.

A candidate was named: Trail of Bits' cryptography team. That name is not an acceptance, a quote, or a started review.

Reproduce the hashes from that revision:

```
git checkout f1a582a1fe4aef6d1a5e9e444af233416d80b3ef
sha256sum src/lib/qvitrn/vault-core.mjs src/lib/qvitrn/vault-pay.mjs docs/qvitrn/SEAL-SPEC.md tools/verify.mjs
```

Local developer tests of the continuity stand-in are not part of this review. A real user run has not been recorded. AWS KMS has not been called.
