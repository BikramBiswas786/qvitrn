# PQSpendGate v1 retired (14 Nov 2026, 12:30–12:42 IST)

**Gap.** After 193 users / 8,880 credit were copied into PQSpendGate2 (0.0.11384074) and the migration was closed, the first gate
PQSpendGate v1 (0.0.11380194) still held the same 8,880 credit. `withdraw` in v1 is user-callable, so a migrated wallet could
take its credit out of v1 *and* keep (or withdraw) the copy in v2.

**What the v1 contract allows** (`contracts/PQSpendGate.sol`): no pause, no owner, `desk` is immutable (the operator),
the contract's admin key is itself (immutable). `spend` / `credit` / `deskBind` are desk-only; `withdraw` is anyone's own credit.
QVUSD (0.0.11345194) has no freeze, wipe or pause key, so the token cannot be frozen in v1 either.
A blanket desk drain (one `spend` per 5 QVUSD, ~1,827 calls, ~0.11 HBAR each) was rejected as too costly.

**What was done (cheapest sound route).**
1. 182 of the 190 wallets with v1 credit are desk-held E2E test wallets (keys only on the desk box, never in the repo).
   Each withdrew its whole v1 credit itself (one call) and returned the QVUSD to PQFaucet2 0.0.11383404:
   182/182 withdraws SUCCESS, 182/182 returns SUCCESS, 8,577 QVUSD. 89 of them first got 0.15 HBAR from the operator (10 transfers).
2. The other 8 wallets (303 credit) are not desk-held. The desk spent their v1 credit to the v1 treasury (the operator) with
   `spend(service="v1-retire")`, 64 successful calls (41 stale-nonce reverts during relay lag moved nothing). Their v2 credit is
   untouched, so nobody lost credit: it lives in v2 only.
3. v1 still held 7,250 QVUSD that backed no credit. The desk credited it to one desk-held wallet, which withdrew it and returned
   it to PQFaucet2 (0.0.10015230@1794640278.802729584, 0.0.11383570@1794640281.865436356, 0.0.11383570@1794640283.054215260).

**Result.** v1 `totalCredit` = 0 and v1 QVUSD balance = 0. Because `credit()` requires backing, v1 can never hold credit again,
so nothing in v1 can be spent or withdrawn a second time. v2 credit unchanged (8,879; one credit was spent in v2 before).

**Proof** (`v1-retire/prove-attempt.json`):
- Real v1 `withdraw` from migrated wallet 0x065f…2894: 0.0.11383775@1794640297.149229652 → CONTRACT_REVERT_EXECUTED (reason `credit`).
- Real desk v1 `credit`: 0.0.10015230@1794640298.705543720 → CONTRACT_REVERT_EXECUTED (reason `backing`).
- Simulated v1 `withdraw` from an outside wallet → `credit`; desk v1 `spend` with the right nonce → `credit`.
- Same migrated wallet still pays in v2 on the live site: it bound a fresh ML-DSA-65 key (`bindKey`, 0.0.11383775@1794640297.592442592),
  then paid 1 QVUSD through https://qvitrn.vercel.app/api/onboard: spend 0.0.10015230@1794640308.456535909, credit 49 → 48, side-topic seq 196.

**Cost.** Operator: about 26.6 HBAR (13.35 HBAR of it moved to test wallets as top-ups). Test wallets paid their own withdraw fees (about 0.08 HBAR each).
The 303 QVUSD sent to the operator is swept into PQFaucet2 by the existing `sweepIncome` (no operator float).

**Site.** `/api/onboard` gate status now also reports `legacyTotalCredit` and `legacyRetired` for audit. /start says the old gate is retired.

Files: `v1-retire/state-before.json`, `state-after.json`, `retire-log.json` (every tx id), `prove-drain.json`, `prove-attempt.json`;
scripts `scripts/gate2/v1-state.mjs`, `v1-retire.mjs`, `v1-prove.mjs` (they read keys from the desk box at run time and print none).
