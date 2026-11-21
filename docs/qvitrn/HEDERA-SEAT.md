# Hedera seat (Person 3): independent live-write path

Hedera testnet only. This document covers the Hedera seat changes from the 21 Nov 2026 Hedera seat audit (`hedera-seat-independence`). Midnight (Person 1) and Starknet (Person 2) code is not changed.

## What is separate now

| Piece | Hedera seat | Shared before |
|---|---|---|
| Write route | `POST /api/rail/hedera` | same route, but it used the shared gate |
| Session | `GET/POST /api/rail/hedera/session`, cookie `hd_rail_session` (HttpOnly, SameSite=Strict) | `/api/rail/session` cookie `ag_rail_hedera` (Origin check only). The Hedera gate ignores it now |
| Rate limit | `hedera_rail_quota` (migration 0006): per account 6/h, per IP 6/h, 20 units/h, global 60 writes/day | `action_guard_rail_quota` (shared, per IP only) |
| Replay guard | `hedera_rail_replay`: each live-write nonce is used once | none |
| Desk balance | refused below `HEDERA_MIN_OPERATOR_TINYBAR` (default 2,000,000 = 0.02 HBAR) | none |
| Signing | through `operator-signer.server.ts` (external signer first for the main topic) | direct `HEDERA_OPERATOR_KEY` |
| Code | `src/lib/actionguard/seats/hedera/*` imports no Midnight/Starknet code (tested) | |

## Live write, step by step

1. The browser asks `GET /api/rail/hedera/session?account=0.0.X` for a challenge. The account must be on the live-write list.
2. The connected Hedera wallet signs the challenge (`personal_sign`). `POST /api/rail/hedera/session` checks the signature against the account's ECDSA key on the testnet mirror, and uses the challenge once.
3. The session cookie lasts 15 minutes and authorizes Hedera only.
4. `POST /api/rail/hedera` with `confirm: "testnet-move"` and a fresh `nonce` (16–80 letters/digits). The gate checks the session, the list, the nonce, the store, the desk balance and the quotas, then writes one `q-vitrn/rail@1` record. The record now carries `nonce`, `by` and `ts`.

A dry run (`dryRun: true`) needs none of this and writes nothing.

## Shared bridge (`/api/rail` `op: "bridge"`)

On current `main` this route only checks an ML-DSA intent and writes nothing, for every chain (the live cross-rail move was removed upstream). Hedera writes happen only at `/api/rail/hedera`, through the gate above. The Hedera gate still accepts a `nonceKey`, so a future bridge leg can reuse it.

## Verification

Topics `0.0.11345042` and `0.0.11361992` have no submit key (they cannot be changed: no admin key). The Hedera readers now accept records only from desk accounts:

- `verifyRollup` (`/api/verify`): a rollup root from any other payer is refused.
- `readVerified`: an anchor from any other payer is `verified: false`.
- `readMaterial`: chunks only from desk accounts; duplicate chunk numbers are refused.
- Action Guard public archive list: only desk-written notes.

Desk accounts: operator `0.0.10015230`, backup `0.0.11383399`. Add more with `HEDERA_TRUSTED_WRITERS`.

## Environment

| Variable | Meaning | Default |
|---|---|---|
| `HEDERA_RAIL_WRITERS` | accounts that may open a live-write session (comma list). Empty = live writes off | `0.0.11353312,0.0.11353344,0.0.11367831` |
| `HEDERA_RAIL_SESSION_KEY` | HMAC key for Hedera challenges/sessions | falls back to `ACTION_GUARD_COOKIE_KEY`; a Vercel deploy refuses sessions with neither |
| `DATABASE_URL` | durable quota and replay store. Any Vercel deploy refuses live Hedera writes without it | — |
| `HEDERA_TRUSTED_WRITERS` | extra accounts whose topic records the seat trusts | — |
| `HEDERA_MIN_OPERATOR_TINYBAR` | desk balance floor for live writes | `2000000` |

## Browser wallet

The browser wallet (Hedera testnet, chain 296) now:

- encrypts keys at rest with a non-extractable AES-GCM key in IndexedDB, and moves old plain keys over on first use;
- asks before every `personal_sign`, every transaction and every Hedera body signature.

Automated browser tests must accept the dialog (`page.on("dialog", (d) => d.accept())`).

## Not done here (needs the owner or other seats)

- **Topic submit key, token freeze/wipe/pause keys, topic auto-renew account.** These are on-chain admin changes. They were not made.
- **Operator refund.** This is the owner's decision. No funds were moved.
- **Site-wide CSP (`'unsafe-inline' 'unsafe-eval'`).** It is shared by all seats, and Midnight WASM may need eval. It needs sign-off.
- **The bridge intent signature (`pq-bridge.ts`).** Shared code; on current `main` the bridge writes nothing, so it is not a Hedera write path.
- **`tools/verify.mjs` payer check.** The file is signed (`verify.sha384`/`verify.sig`), and changing it needs the owner to re-sign.
- **About 50 other direct `HEDERA_OPERATOR_KEY` call sites and other topic readers.** These are follow-ups.
