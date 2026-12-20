# Post-quantum public-key samples

These public keys are demonstration identities generated locally with `pqclean@0.8.1` (WebAssembly backend). They are not production trust roots and are not wired into the wallet, Hedera signing, or the deployed application. No private keys are included.

| Algorithm | Public key bytes | Private key bytes | Signature bytes |
| --- | ---: | ---: | ---: |
| ML-DSA-65 | 1952 | 4032 | 3309 |
| Falcon-512 | 897 | 1281 | Variable |
| Falcon-1024 | 1793 | 2305 | Variable |

ML-DSA-65's 3309-byte size refers to its signature, not its public or private key. Falcon signatures have variable-length encodings; padded variants use different fixed formats.

`public-samples/manifest.json` records decoded public-key sizes and SHA-256 fingerprints. The `.public.b64` files encode raw public-key bytes, not PEM or DER.

The original local generation passed a sign/verify self-test for all three pairs. That is a functional check, not an independent security audit or certification of the library. Existing PQC APIs may use different formats; do not assume these samples interoperate without format checks.

Keep private keys outside source control and deployment bundles. Generate independent keys for each real identity; do not adopt these sample identities as production keys. This change does not add a key-generation CLI or modify runtime configuration.
