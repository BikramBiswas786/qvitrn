# Hedera seat (Person 3): independent, gated writes

Hedera testnet only. This builds on main's three-seat split: the Hedera seat server code is in `src/lib/actionguard/seats/hedera/` and its pages are in `src/seats/hedera/`. Midnight (Person 1) and Starknet (Person 2) code is not changed. This supersedes PR #4.

## What the Hedera seat owns

| Piece | Hedera seat |
|---|---|
| Write endpoint | `POST /api/rail/hedera` (dry run unless `confirm: "testnet-move"`) |
| Session | `GET/POST /api/rail/hedera/session`: an allowed Hedera account signs a one-time challenge (`personal_sign`, checked against its ECDSA key on the testnet mirror). Cookie `qv_hedera_session` (HttpOnly, SameSite=Strict), sent only to `/api/rail/hedera` and `/api/action-guard/hedera`. Key: `HEDERA_SEAT_SESSION_KEY` (the shared `ACTION_GUARD_COOKIE_KEY` is not used) |
| Action Guard writes | `POST /api/action-guard/hedera`: `approve-report`, `anchor-evidence`, `anchor-public`. The seat is set on the server; the body's `seat`/`chain` is replaced |
| Signer | `signer.server.ts`: main's Hedera seat signer (`HEDERA_OPERATOR_ID` / `HEDERA_OPERATOR_KEY`, fee cap `HEDERA_TOPIC_MAX_FEE_TINYBAR`, default 0.03 HBAR), moved into one function. Reached only from the two seat endpoints (tested) |
| Rate limits | main's `action_guard_rail_quota` table (migration 0005), keys `hedera:q:*` (every Hedera row is under `hedera:`; Starknet uses `starknet:`): per account 6/h, per IP 6/h, 20 units/h, global 60 writes/day. Atomic upsert. No new table or migration |
| Replay guard | same table, keys `hedera:once:*` (product payer nonces: `hedera:payer-once:*`): each nonce and each session challenge is used once |
| Operator balance | live writes pause below `HEDERA_SEAT_MIN_OPERATOR_TINYBAR` (default 0.02 HBAR) |
| Boundary | `src/lib/actionguard/seats/hedera-boundary.test.mjs` (two-way, including API routes, bridge, shared rail) |

## Action Guard (`src/lib/actionguard/http.mjs`)

`writeAnchor` is the module's only Hedera topic write. It no longer signs anything itself (the `onboard.server` import is gone). It needs a Hedera seat writer that only `/api/action-guard/hedera` injects, after it has checked a Hedera session and the writer list. Before the write, the seat gate checks the nonce, quotas and balance. On the shared `/api/action-guard`:

- `anchor-public` (including with no seat) is refused with 403 after the public read. Nothing is written.
- `anchor-evidence` is refused with 403 before any GitHub call.
- `approve-report` is refused with 403 even when the body says `seat: "hedera"`.

The post-quantum key and signing code in `http.mjs` is unchanged.

## Shared `/api/rail` and the bridge

They do not import the Hedera seat, the Hedera SDK, `operator-signer` or `onboard.server`, and they do not name `HEDERA_OPERATOR_KEY` (tested). The shared `submitHederaAnchor` in `seats/session-client.ts` now returns a refusal; the Hedera pages use the seat's own client.

## Verification (topic readers)

Topics `0.0.11345042` and `0.0.11361992` have no submit key. Readers accept records only from the operator (`0.0.10015230`), the backup desk (`0.0.11383399`), `HEDERA_OPERATOR_ID`, and `HEDERA_TRUSTED_WRITERS`. Code: `src/lib/qvitrn/topic-trust.mjs`. This covers `verifyRollup`, `readVerified`, `readMaterial` and the Action Guard archive list.

## Environment

| Variable | Meaning | Default |
|---|---|---|
| `HEDERA_SEAT_SESSION_KEY` | HMAC key for Hedera seat challenges and sessions. Any Vercel deploy refuses live Hedera sessions without it | — |
| `DATABASE_URL` | durable quota and replay rows (migration 0005 must be applied). Any Vercel deploy refuses live Hedera writes without it | — |
| `HEDERA_SEAT_WRITERS` | accounts that may open a live-write session (comma list). Empty = live writes off | `0.0.11353312,0.0.11353344,0.0.11367831` |
| `HEDERA_OPERATOR_ID` / `HEDERA_OPERATOR_KEY` | seat signer (same names as main) | `0.0.10015230` / — |
| `HEDERA_TOPIC_MAX_FEE_TINYBAR` | fee cap per topic message (same name as main) | `3000000` |
| `HEDERA_SEAT_MIN_OPERATOR_TINYBAR` | operator balance floor for live writes | `2000000` |
| `HEDERA_TRUSTED_WRITERS` | extra accounts whose topic records readers accept | — |

## Browser wallet

The browser wallet (Hedera testnet, chain 296) encrypts keys at rest with a non-extractable AES-GCM key in IndexedDB, and asks before every signature and transaction. Automated browser tests must accept the dialog.

## Not done here

- **Topic submit key, token keys, topic auto-renew.** These are on-chain admin changes; none were made.
- **Operator refund or top-up.** This is the owner's decision. The operator holds about 0.035 HBAR; live writes pause at 0.02.
- **Site-wide CSP.** Shared by all seats; needs sign-off.
- **The bridge intent signature (`pq-bridge.ts`).** Shared, and the bridge writes nothing.
- **`tools/verify.mjs` payer check.** The file is signed and needs the owner to re-sign it.
- **About 50 other product `HEDERA_OPERATOR_KEY` call sites and other topic readers.** These are follow-ups.
