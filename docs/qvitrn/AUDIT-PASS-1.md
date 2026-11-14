# Audit pass 1 — 11 November 2026

**This is not an independent audit.** The author of the desk read the product paths a buyer actually hits and wrote down what they do, what was wrong on the page, and what this pass changed. No outside reviewer signed it. Until that review exists, the product is **not audited**.

Scope: `vault-core.mjs`, `vault-pay.mjs`, the vault HTTP route, the seal and stamp path, the threshold and job pages a Quick run drives, and the pages that stated a dollar price. Not in scope: a line-by-line proof of the threshold WASM, the Falcon or SP1 backends, or the Solidity bytecode against the source. Those need the outside review named in `MAINNET-PLAN.md`.

## Vault

vault@2 encrypts with AES-256-GCM. The file key is SHA-256 of the domain `q-vitrn/vault@2`, the ML-KEM-768 shared secret, and the X25519 shared secret. Breaking only one wrap does not yield the key. That construction is not NIST SP 800-56C HKDF. It is what existing `.qvault` files use. This pass did not change it.

The package is signed by ML-DSA-65 and SLH-DSA-SHA2-128s. `/api/vault` refuses secret keys. The payment matcher follows the HBAR transfer list, because the mirror lists the JSON-RPC relay as the sender. A fallback cannot claim a payment older than `notBefore`. One payment stores one file.

A topic message stops at 1,024 bytes. The optional statement `q-vitrn/vault-predicate@1` therefore stores hashes of the signatures, not the signatures. A reader of the topic alone cannot re-check the lattice math. They need the signature bytes, which stay in the `.qvault`. Live note: topic `0.0.11345042` sequence 949, 644 bytes, no plaintext.

The mirror's `/files/{id}` route returns 404 for real files. The file id is the `entity_id` on the file-create transaction. That 404 is not evidence the file is missing.

Opening does not need the website. `public/tools/open-vault.mjs` is generated from `vault-core.mjs`. Its SHA-384 is `public/tools/open-vault.sha384`. The person who runs it still trusts that file. There is no signed release.

## Stamp, batch, seal

The browser hashes the file. The topic receives the hash, the signature material the seal spec allows, and not the file. Check and verify are free and write nothing. Verify can be repeated with `tools/verify.mjs` against the mirror only. A seal that needs the website to stay up is not the product. The website is how you buy the write. It is not how you check it.

## Threshold and jobs

Threshold escrow on `/tescrow` is multi-signature aggregation. The page says it is not a true lattice threshold scheme. `/tthreshold` is a separate WASM path that claims one FIPS-204 signature from a 2-of-3 share. This pass did not re-prove that WASM. Do not treat the two pages as the same construction.

A job receipt binds prompt, model, and output hash. The output file is not the receipt. Groth16 and PLONK wraps are not marked post-quantum. The default job batch mode stays the Merkle root.

The lattice key that spends test credit is created in the browser that pressed Set up. A second browser cannot spend that credit. The server does not hold the key. That is the design, not a bug to "fix" by uploading it.

## Prices

The charged amounts are 0, 1 QVUSD of test credit, or 1 testnet HBAR. Pages that called a stamp "$0.01" were stating a unit sketch as if it were an invoice. This pass removed that from the product page, `/services`, `/path`, and the stamp sentence on `/books`. Hedera's own fee schedule is still quoted where the sentence is about the network's published fee, and it is labeled as not a Q-VITRN invoice.

No dollars are collected. There is no Stripe integration. A downloadable vault receipt (`q-vitrn/vault-receipt@1`) is a pointer to the file id, the payment, and the anchor. It says it is not a tax document.

## Starter balance

Set up sends 0.5 HBAR. The store button stays off under about 1.2 HBAR and says why. The faucet amount was not raised. `setAmounts` on PQFaucet2 needs 2 of 3 guardians and cannot exceed 2 HBAR. This pass did not send that transaction.

## What a hostile host or a large-scale quantum attacker can do

Already sealed, key only offline: reading the host, the operator key, or the ledger does not open the file.

The next seal on a website whose JavaScript was replaced: the key can be stolen at the moment it is created or loaded.

A cryptographically relevant quantum attacker forges the classical Hedera account. It does not, by itself, open the vault.

This desk is not the best post-quantum project. QRL has been in production for years. Algorand has Falcon accounts. This desk is a browser hybrid file plus testnet receipts.

## Gaps still open after this pass

- No independent reviewer.
- No signed binary for the opener.
- No mainnet deployment. See `MAINNET-PLAN.md`.
- Faucet still 0.5 HBAR.
- Threshold WASM not re-proved here.
- The public JSON-RPC relay (Hashio) can reject a wallet transaction with an out-of-memory error. That is the relay, not the lattice check. The button has to be retried. The desk must not send a second HBAR while a payment is already in flight. The vault page already waits.
