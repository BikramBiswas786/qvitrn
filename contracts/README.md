# Marketplace Compact Contract

Privacy-preserving Data NFT marketplace for Midnight Preview.

- Ownership is hash-based (NFT-ZK style). Node operators see only commitments and PQ ciphertext hashes.
- Opening keys and plaintext stay in the browser (existing `dataset-seal.mjs` + 32-word phrase).
- Chunk planner already exists in `src/lib/midnight/data-nft-chunk.mjs` (32 KiB chunks).
- This contract does **not** replace the current receipt, localWrap, or data-cell paths.

## Compile (local)

```bash
compact compile contracts/marketplace.compact contracts/managed/marketplace
```

Requires Compact toolchain matching Preview (ledger 9, language >= 0.28).

## Deploy on Preview

Use Lace (connect to Preview), Midnight.js `deployContract`, and the generated managed API.
Store the contract address. Call circuits via the wallet (`submitTransaction` after balancing/proving).

## Integration

`src/lib/midnight/marketplace-onchain.mjs` prepares the payload using the existing seal and chunk planner.
After compilation, import the generated contract and call `mint`, `listForSale`, `buy`, `transfer`.

Wallet connect/disconnect is already handled in `connector.mjs` (Preview only, API major 4, Lace preferred).

## Trust model

- Vercel serves only static assets.
- Secrets never leave the browser.
- Midnight validators see PQ ciphertext commitments/chunks.
- No Grok or other AI has access to keys.
