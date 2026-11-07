# Stage 6 — Commit-reveal uniform-price batch auction

Module: `src/lib/qvitrn/auction/`. Route: `POST|GET /api/auction`.

## Honesty

| Claim | Status |
| --- | --- |
| `privacyModel` | Always `"commit-reveal"`. |
| `ciphertextComparison` | Always `false`. |
| Paillier / homomorphic price compare | **Not implemented. Not claimed.** The server sees plain integers after reveal. |
| Live Hedera forfeiture / transfer | **One fill submitted.** Sequence 27 moved 1 QVUSD from `0.0.10015230` to `0.0.10728892` at clearing price 9. Both accounts are on this desk. A non-reveal is still `ledgerSubmit: false`. |
| Operator key | Never read. `HEDERA_OPERATOR_KEY` is unused by this module. |

## State machine

Per batch height / sequence:

`OPEN_COMMIT` → `REVEAL` → `SETTLED` (or `FAILED`)

Windows are configurable (`commitWindowMs`, `revealWindowMs`).

## Commit

Client sends:

- `commitment = SHA-384("q-vitrn/auction-order@1\\n{side}\\n{price}\\n{size}\\n{salt}\\n{account}")`
- ED25519 or ECDSA P-256 signature over `q-vitrn/auction-commit@1` canonical bytes
- `marginRef` + `marginAmount` (book entry reference for Stage 7/9 rails)

## Reveal

Must match the commitment hash, account, param bounds, and fall inside the reveal window. Late reveals are rejected.

## Clearing

Uniform price that maximises matched volume over candidate prices taken from submitted orders. Tie-break: midpoint of the closed interval of maximising prices (integer floor of the average of the low and high ends). Orders strictly better than the clearing price fill first; residual size at the clearing price is pro-rata (floor), leftover units by `orderId` lexicographic order.

## Persistence

`AuctionStore` interface with `MemoryAuctionStore` (default) and `FileAuctionStore`. Serverless hosts are single-isolate memory unless you wire an external store.

## API

- `POST /api/auction` body `{ op: "open"|"commit"|"reveal"|"settle"|"status", ... }`
- `GET /api/auction?height=N`
