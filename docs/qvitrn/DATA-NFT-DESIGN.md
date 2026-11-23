# Data NFT — design proposal, not a product

This is not implemented on Midnight. It is not a completion of the downloadable Vault. No chain write was made for this proposal.

## Size definition

1 MiB means the **ciphertext payload**, 1,048,576 bytes, not the original plaintext. UI, tests, and any later contract check must use that definition.

## Midnight limits that block a single-transaction 1 MiB store

Read from https://docs.midnight.network/api-reference/overview/usage-limits on 24 November 2026. The page says Mainnet, Preprod, and Preview share these block limits, and that governance can change them.

- Maximum serialized transaction: 1 MiB.
- `bytes_written` (persistent): 50,000 bytes per block.
- One transaction may use about 65% of one block dimension.
- Per-account rolling limit: 10 MB of transaction data per day.

A 1 MiB ciphertext cannot fit in one persistent write. About 65% of 50,000 is roughly 32,500 bytes of persistent state per transaction. A 1 MiB ciphertext would need many blocks. That cost, DUST, and readback have not been measured. Until they are, this is a prototype design.

## Chunk protocol (local only)

`src/lib/midnight/data-nft-chunk.mjs` plans chunks with object id, index, count, total length, schema `qv-data-nft@0`, a per-chunk SHA-384, and a whole-ciphertext SHA-384. Assembly refuses a missing, duplicate, wrong-index, wrong-object, tampered, or unknown-format set and returns no bytes. These tests do not touch a chain.

## What would have to be true before any “on-chain file” claim

- Ciphertext chunks live in contract state, not a hash, CID, or URL.
- An independent reader rebuilds and decrypts without Vercel.
- If the product says PQ-owned, the contract rejects an owner change without a valid PQ authorization. A browser check does not count.
- Negative tests cover the cases above on the named network.
- Copy says the encrypted bytes are on Midnight only after that test passes.

Until then: prototype. Not AI-proof, not impossible to copy, not forever safe, not production.
