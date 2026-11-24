# Interim claim wording

Use only these sentences until an independent review maps them again.

- A `.qvault` of at most 8 MiB is encrypted in the browser with AES-256-GCM. The key wrap for `q-vitrn/vault@2` is ML-KEM-768 and X25519 together. The package is signed with ML-DSA-65 and SLH-DSA-SHA2-128s. Libraries: `@noble/post-quantum@0.7.1`, `@noble/curves@1.9.1`.
- The user keeps the package and `vault-keys.json`. The site does not.
- If a store is recorded, Midnight Preview stores a statement digest. It does not store the file.
- The desk pays that store in test tokens. That authorization is not a post-quantum signature.
- This is an experimental Preview. It is unaudited. It does not guarantee against implementation flaws, a compromised device, data loss, or future cryptanalysis.

Do not write “post-quantum,” “quantum-resistant,” or “safe for years” as a blanket line.
