# Author review of the vault — 11 November 2026

This is not an independent audit. The same desk that wrote the code read `src/lib/qvitrn/vault-core.mjs`, `src/lib/qvitrn/vault-pay.mjs`, the predicate branch of `src/routes/api/vault.ts`, and `scripts/seal/open-vault.mjs`, and wrote down what they do. No outside reviewer signed this. The wider pass, including stamp, threshold, jobs, and the dollar-priced pages, is `AUDIT-PASS-1.md`. This note stays the vault-only reading. Neither one is an independent audit.

## What the seal is

vault@2 encrypts the file with AES-256-GCM. The file key is `hybridAesKey`: SHA-256 of the domain string `q-vitrn/vault@2\n`, the ML-KEM-768 shared secret, and the X25519 shared secret, concatenated. Breaking only one wrap does not yield the file key.

That construction is domain-separated hashing. It is not NIST SP 800-56C HKDF. It is what vault@2 files already use. Changing it would make existing `.qvault` files unreadable. A different KDF would be a new package version, not a silent edit of this one.

The package is signed with ML-DSA-65 (FIPS 204, 3,309-byte signature) and SLH-DSA-SHA2-128s (FIPS 205, 7,856-byte signature). Opening is decapsulation, then AES-GCM. The header of `vault-core.mjs` says it is not zero-knowledge and not homomorphic. That sentence is still true.

`/api/vault` rejects a body that contains `kemSecretKey`, `dsaSecretKey`, `xSecretKey`, or `slhSecretKey`. The plaintext is not a field the store route accepts.

## Why the ledger does not hold the secret

A Hedera topic message stops at 1,024 bytes. One ML-DSA-65 signature does not fit. An SLH-DSA signature does not fit. The file key must not be written there even if it did fit.

Fully homomorphic encryption was not added. An evaluation key published on a ledger can become a decryption path, and this desk does not have a production FHE scheme for AES-256-GCM plus ML-KEM. A classical Groth16 or PLONK proof is not post-quantum. A STARK that proves “this ciphertext opens to this hash” is not built. Putting either on the topic would be a weaker story, not a stronger one.

## The one optional on-chain method

`q-vitrn/vault-predicate@1` is a public statement, not a second copy of the file.

The browser builds one canonical string: version, package SHA-384, plaintext SHA-384, and a short label. It signs that string with the vault’s ML-DSA-65 key and SLH-DSA key. The wallet also `personal_sign`s the same string. The server checks both lattice signatures, recovers the wallet address, and checks it against the mirror account. Only then does it submit a topic note.

The note contains the two SHA-384 hashes, the cleaned label, the account id, and SHA-384 of the public key and of each signature. It does not contain the key, the plaintext, the ciphertext, or the signature bytes.

A reader of the topic alone cannot re-run ML-DSA verify, because the signature bytes are not in the message. They can re-run it if the holder gives them the signatures: hash those bytes and compare to `sigSha384` and `slhSigSha384`, then verify. The signatures already sit in the `.qvault`. The topic is a commitment that those hashes were checked before the operator wrote the note. The operator pays the topic fee. There is no extra charge and no dollar invoice. Spam of valid statements spends operator testnet HBAR. That is acceptable on testnet and is not a mainnet control.

## Payment matcher

`findVaultPayment` does not trust `contracts/results.from`. On the public testnet relay that field is the JSON-RPC relay (`0.0.7314364`), not the user. A payment counts only when the transfer list shows the payer losing at least 1 HBAR and operator `0.0.10015230` receiving at least 1 HBAR, with result SUCCESS.

A hash that is not on the mirror yet is a retry, not a second charge. Fallback to “a recent unused payment from this account” runs only when the caller sets `allowFallback`. `notBefore` drops an older payment so a fallback cannot spend it. A payment already tied to a file is refused.

The mirror path `/api/v1/files/{id}` returned 404 for file `0.0.11409903` and for `0.0.11396236` after both were created. The file id is the `entity_id` on the file-create transaction, followed by appends and a key-clear update. A 404 from that REST path is not proof the file is missing.

## Opening without this website

`node scripts/seal/open-vault.mjs file.qvault vault-keys.json` reads the package and the key file in one process and writes the plaintext. It does not call the desk. A local test seals a sentence, checks that the predicate canonical string does not contain that sentence, checks that a tampered string fails verify, and opens the file through that script.

You still trust the copy of the code you run. There is no signed release binary and no reproducible-build attestation. Host JavaScript can still steal a key that is typed into the live site. Already-sealed files opened only with this script, key never loaded in the browser again, do not need the site.

## What this review does not claim

- Not an independent audit.
- Not a proof that lattice schemes survive every future paper.
- Not “a government with a quantum computer cannot break this.” The paying account is classical ECDSA.
- Not mainnet. See `docs/qvitrn/MAINNET-PLAN.md`.
- Not a fiat invoice. What moves is testnet HBAR and testnet QVUSD.
