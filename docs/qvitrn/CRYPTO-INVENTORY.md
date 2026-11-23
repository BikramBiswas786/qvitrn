# Crypto inventory — Midnight Preview paths

Revision checked: `b8ca33b` on branch `vault-rc-anchor`, plus the files in this commit. This is a reading of the code. It is not an independent review and it is not a claim that the whole service is post-quantum.

Libraries read from `node_modules`: `@noble/post-quantum@0.7.1`, `@noble/hashes@2.4.0`, `@noble/curves@1.9.1`, `@noble/ciphers@2.4.0`.

| Component | Class | Algorithm | Where | Notes |
| --- | --- | --- | --- | --- |
| Vault file encryption | hybrid | AES-256-GCM, 12-byte random IV | `src/lib/qvitrn/vault-core.mjs` | Symmetric. The key is derived from the wrap. |
| Vault key wrap v2 | hybrid | ML-KEM-768 and X25519, SHA-256 of both shared secrets | same | Breaking only one wrap does not yield the AES key, as written. |
| Vault key wrap v1 | post-quantum | ML-KEM-768 only | same | Older format. Still opened if the package says so. |
| Vault package signatures | post-quantum | ML-DSA-65 and SLH-DSA-SHA2-128s | same | Both sign the package. |
| Desk statement signatures | post-quantum | ML-DSA-87 and SLH-DSA-SHA2-256f | `src/lib/midnight/desk-keys.mjs` | Desk keys. Not the vault key. |
| Package fingerprint | classical hash | SHA-384 | vault-core | Integrity, not a signature. |
| Statement digest | classical hash | SHA-256 domain tag | `desk-statement.mjs` | What Midnight stores. |
| Midnight payer | classical | desk session / chain account | desk HTTP | Transaction authorization is not claimed post-quantum. |
| Browser transport | classical | HTTPS to the site | browser | Site trust path. |
| Offline opener | same as vault | same algorithms | `public/tools/open-vault.mjs` | Does not call the site. |
| Recovery Lab shares | mixed | threshold rehearsal in `src/lib/continuity` | recovery page | Synthetic. Not a vault opener. |

What this does not say: no number of years, no end-to-end post-quantum claim, no claim that Midnight stores the file.
