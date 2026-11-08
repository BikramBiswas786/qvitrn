# Amortized STARK / hash proofs for job batches (deferred)

Research pick from Drake / CAPSS (2025–2026). Goal: replace the Merkle-only `/jobbatch` root with an amortized STARK (or hash-based IOP) so one compact proof covers a batch of AI job receipts before QVUSD settlement.

## Status this session

**Blocked / deferred.** No production-ready JavaScript STARK prover suitable for a Vercel desk was wired here. Candidate libraries (Winterfell, Plonky3, jstprove) are Rust/C++ oriented; embedding them needs a WASM build and parameter work beyond this pass. The live `/jobbatch` path remains a SHA-384 Merkle commitment with per-leaf inclusion proofs (`node scripts/verify.mjs jobbatch` / `jobbatch-proof`).

## Next engineering step

1. Pick one open prover with a maintained WASM or Node binding.
2. Prove a fixed AIR over leaf digests already used by `jobbatch`.
3. Anchor the proof digest (not the full proof) on topic `0.0.11345042`; keep stranger verification offline.
