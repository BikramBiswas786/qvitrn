# PQ Data NFT — separate product

This is a distinct product from the existing seal / vault / action-guard / recovery flows.
It does not modify those pages or their contracts.

## Size

There is no fixed 1 MiB requirement. The supported ciphertext payload is whatever the measured Midnight limits actually accept after contract compilation, proof size, and persistent-write budgeting.
Chunks are sized to stay inside the published bytes_written and transaction envelopes. Capacity is recorded after testing on the named network, not assumed from documentation.

## What it does

- Client encrypts the file locally with a fresh DEK (AEAD). Plaintext never leaves the browser.
- Ciphertext is planned into resumable chunks with per-chunk and whole-object commitments.
- A Midnight desk seal records the object commitment and ownership.
- Authorized parties receive a key envelope through a separate grant path and decrypt locally.
- Marketplace page lets owners list and transfer the token. Transfer does not move ciphertext.

## Non-negotiable truths (shown in the UI)

- A PQ signature does not decrypt.
- Public ciphertext can be copied.
- Decryption exposes plaintext to its endpoint.
- Key sanitization does not erase chain bytes.

## Status

Prototype routes live at /midnight/data-nft and /midnight/marketplace.
Chunk planner and assembly tests already exist and refuse incomplete or conflicting sets.
On-chain chunk writes reuse the existing desk-paid seal pattern until measured capacity and a dedicated contract schema are finalized.
