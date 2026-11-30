# Marketplace Compact Contract

Privacy-preserving Data NFT marketplace for Midnight Preview.

## Storage modes (user-selectable at mint)

- **commitment**: dataCommitment only on ledger.
- **hybrid**: dataCommitment + dataCellId (reuses existing data-cell anchor path).
- **ledger-chunks**: chunk hashes + full chunk bytes on ledger (Bytes<32768> map, respects cell limits).

Node operators see the PQ ciphertext (or its chunks/commitment). Opening keys and plaintext stay in the browser.

## Compile

```bash
compact compile contracts/marketplace.compact contracts/managed/marketplace
```

## Full wiring

`src/lib/midnight/marketplace-onchain.mjs` exports `prepareMintPayload(fileBytes, title, mime, kemPk, mode)`.

After compiling and deploying on Preview:

1. Call `mint` with the prepared payload and chosen StorageMode.
2. For ledger-chunks: call `storeChunkBytes` per chunk.
3. For hybrid: post to existing data-cell anchor, then `setDataCell`.
4. List / buy / transfer via the contract circuits. Wallet signs via Lace on Preview.

Existing receipt, localWrap, and data-cell paths remain intact.

## Trust model

Vercel serves static assets only. Secrets never leave the browser. No AI or third party can access keys.

Wallet connect/disconnect is handled by `connector.mjs` (Preview, Lace preferred).
