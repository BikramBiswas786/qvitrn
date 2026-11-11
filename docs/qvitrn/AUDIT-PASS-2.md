# Audit pass 2 — 11 November 2026

**This is not an independent audit.** Pass 1 read the buyer paths and the price pages. This pass reads the two constructions pass 1 deferred: the threshold signature path, and the job-batch soundness flag. It also checks that the downloadable tools still match the source they claim to be generated from. No outside reviewer signed it. The product is still **not audited**.

## Threshold is two products, not one

`/tescrow` and `/escrow` collect k independent ML-DSA-65 signatures. The page and `docs/qvitrn/THRESHOLD-ESCROW.md` say this is multi-signature aggregation, not a lattice threshold scheme. The Quick run says the same: the other signers are desk test keys.

`/tthreshold` is a different construction. `src/lib/qvitrn/threshold-wasm.ts` loads `/wasm/qv-threshold.wasm`, a Go proof of concept from ePrint 2026/013 compiled to WebAssembly. `thresholdKeygen` and `thresholdSign` run in the browser. The honesty string in `src/lib/qvitrn/tthreshold.ts` calls it an academic proof of concept, not production.

What the server actually checks, in `verifyThresholdSignature`:

- Exactly `t` distinct party indices are named.
- The signature verifies under the registered public key with `noble` ML-DSA (`ml_dsa44`, `ml_dsa65`, or `ml_dsa87`).
- Round-transcript hashes, if present, rebuild the stated root.

What the server does not check:

- That the named parties held separate devices.
- That fewer than `t` shares could not have produced the signature.
- The WebAssembly itself. This pass did not re-prove the WASM against FIPS 204 or against the paper.

The Quick run makes this concrete. `recipes.ts` calls `thresholdKeygen` and `thresholdSign` in the same browser tab, with every share in that tab. The comment in `threshold-wasm.ts` says all parties are simulated in one tab. A signature that verifies is evidence that some holder of the key material signed. It is not evidence of a 2-of-3 ceremony across three people.

`scripts/tthreshold.test.mjs` does one useful thing when the native binary is present: a 2-of-3 ML-DSA-44 signature from the CLI verifies with `noble` `ml_dsa44.verify`. That shows the wire format is a normal ML-DSA signature. It does not show the share split is enforced.

This pass changed the products page so it no longer says "browser 2-of-3 ML-DSA-65" as if escrow and the WASM path were the same thing.

## Job batch

The default Quick run is a Merkle root of job hashes, not a STARK. The STARK paths are labeled. `jobbatch-stark.ts` says `pqSound=true` only for a STARK receipt with no Groth16 or PLONK wrap, and calls the path an academic proof of concept. `/jobbatch` says the same for the SP1 backend. The API refuses a STARK note that claims to be real without `pqSound: true`, unless it is explicitly a dev-mode logic check.

This pass did not re-run the RISC Zero or SP1 provers. Do not describe a job batch as a post-quantum proof unless the note says `pqSound: true` and names a STARK-only scheme.

## Downloadable tools

`public/tools/open-vault.mjs` is generated from `src/lib/qvitrn/vault-core.mjs`. Its SHA-384 is in `open-vault.sha384`. A local test still opens a sealed sentence through that file.

`public/tools/verify.mjs` is generated from `scripts/seal/seal-core.mjs` and `scripts/seal/verify-cli.mjs`. This pass added `verify.sha384` beside it, written by `scripts/seal/build-verify.mjs`. A reader can check the download without trusting the page that linked it. They still trust the file they then run. There is no signed release.

## What did not change

- `hybridAesKey` is still domain-separated SHA-256, not NIST SP 800-56C HKDF. Changing it would make existing `.qvault` files unreadable.
- The faucet still sends 0.5 HBAR. The store button still stays off under about 1.2 HBAR. `setAmounts` was not called.
- No mainnet identifier exists. `MAINNET-PLAN.md` is still a document.
- No dollars are collected.
- The predicate topic note still holds hashes of the signatures, not the signatures. A reader of the topic alone still cannot re-check the lattice math.

## Still open

- No independent reviewer. Scope for that review: `vault-core.mjs`, `vault-pay.mjs`, `SEAL-SPEC.md`, `verify.mjs`, and a decision on whether the threshold WASM is in or out.
- No signed binary.
- No separate-device threshold ceremony. The one-tab Quick run should stay labeled a demo.
- No tool that takes a topic sequence plus the signature bytes from a `.qvault` and re-checks the predicate. That is the next build, not this pass.
- The public JSON-RPC relay can still reject a wallet transaction when it is out of memory. Retry the button. Do not send a second HBAR.
