# PQFaucet: onboarding funds held by a contract (testnet)

Since 9 Nov 2026 (commits 3ca3682, 1a8bd47), new wallets on `/start` and on every Quick run panel get their starter funds from the **PQFaucet** contract, not from a transfer out of the operator account. Testnet only. Test HBAR and test QVUSD have no price. No keys are in this repo.

## PQFaucet2 `0.0.11383404` (live since 9 Nov 2026, 22:50 IST; commit 8a0f413)

PQFaucet2 replaces v1 (`0.0.11382694`) below. It keeps every v1 rule and adds three things:

- Refund backing, gate top-ups and bridge/royalty payouts are paid by the contract, not by the operator.
- There is a second desk.
- A guardian can revoke its own approval.

Source: `contracts/PQFaucet2.sol`. Scripts and logs: `scripts/faucet/v2/` and `docs/qvitrn/faucet-v2/`. M = `https://testnet.mirrornode.hedera.com/api/v1/contracts/results/`.

| Item | Value |
|---|---|
| Contract | `0.0.11383404`, EVM `0xec7296bc15f667a4269adb768733e28751788f7d`. Deploy [0x50a51e9f…](https://testnet.mirrornode.hedera.com/api/v1/contracts/results/0x50a51e9f129d935d00137eee00fedfa5edc003d0a86d855732a68166153a23fc), associate [0xe057899c…](https://testnet.mirrornode.hedera.com/api/v1/contracts/results/0xe057899c502299cc1788d57c51b5583fc7ae7bb7ec8b5368d69e8bb8a0a273f4) |
| Desks | Operator `0.0.10015230`, and backup `0.0.11383399` (EVM `0x71d1b8b513bfb25e0deca429b04b34291cd6058c`). The backup was added with `setDesk` by two owner guardians: [0x68014bf8…](https://testnet.mirrornode.hedera.com/api/v1/contracts/results/0x68014bf88958b5167d3f9d0abef2bf26d2d275771f18bff0b217fa8a3427a4dc) by 0.0.11353312, executed by [0x768288b9…](https://testnet.mirrornode.hedera.com/api/v1/contracts/results/0x768288b9a609aa04116b1af43538335ab0fda9c4ddb0430f96898acc57d1f5e9) from 0.0.11353344. The backup key is only in the Vercel env and the box secrets |
| Server failover | The desk sends faucet calls with the operator first. If the operator key or payer fails, it sends them with the backup desk. Live drill: [0.0.11383399@1794245065.372647983](https://testnet.mirrornode.hedera.com/api/v1/transactions/0.0.11383399-1794245065-372647983) (`fundDesk: backup`) |
| `fundGate(amount, ref)` | Desk only. Sends QVUSD to PQSpendGate. Each ref is used once; at most 2,000 per call (code ceiling) and 10,000 a day (ceiling 20,000). Used for refund backing (`refund:<authHash>`) and gate top-ups |
| `payOut(to, amount, ref)` | Desk only. At most 5 QVUSD per call and 300 a day (ceiling 1,000). Used for bridge bonds and royalties |
| `revoke(id)` | A guardian takes back its own approval before the action runs. Drill: `faucet-v2/revoke-drill.json` |
| Guardians | Unchanged: operator, 0.0.11353312 and 0.0.11353344. Any one can pause; 2 of 3 for everything else, including `setLimits` |
| Migration from v1 | 0.0.11353312 paused v1 ([0x57181eab…](https://testnet.mirrornode.hedera.com/api/v1/contracts/results/0x57181eab3f5d5e80a091afa0548e145350ed56abc62128120aabcbe215bcd046)). All of it (1,526.89 HBAR, 988,120 QVUSD) went to v2 with two owner approvals: [0x3e6b3525…](https://testnet.mirrornode.hedera.com/api/v1/contracts/results/0x3e6b35257a349d839ce72769cfae07d7afb1d0d00a6a91e059c9dd542d0a1042) and [0xda2fe55e…](https://testnet.mirrornode.hedera.com/api/v1/contracts/results/0xda2fe55eca67a5d368e6ae3733a6ef0ab55e77b996690f096cbfb9bdc8d10c1b). No operator was involved |
| Stray v1 approval | `0x16de319d…`, 1-of-3 by the operator. v1 can't revoke it. v1 is paused and empty, and the second approval reverts with `hbar-send` (dry run), so it can never move funds |
| Gate top-up drill | [0xf5e68dca…](https://testnet.mirrornode.hedera.com/api/v1/contracts/results/0xf5e68dca58b8ae49b5dc361f52484a0802cb19796e9d85d7863f71142e48593a): gate 14,954 → 15,954, faucet −1,000, operator unchanged. The same ref reverts with `ref` |
| Income sweep | PQSpendGate is immutable and pays spends to the operator. The desk moves anything above a 300 QVUSD float into PQFaucet2: [1,295 QVUSD](https://testnet.mirrornode.hedera.com/api/v1/transactions/0.0.10015230-1794243208-419131872) |
| Live status | `GET /api/onboard?faucet=1` returns `faucetStatus` with flows (gateToday, payoutToday, totalToGate, totalPaidOut) and desks. At 23:20 IST: 1,391.89 HBAR, about 985,000 QVUSD, 54 claims |

## PQFaucet v1 `0.0.11382694` (superseded 9 Nov 22:50 IST: paused, emptied into PQFaucet2)

| Item | Value |
|---|---|
| Contract | `0.0.11382694`, EVM `0x792e314ac4a5c2aaccf4c97519347af0fd7f2627` · [Hashscan](https://hashscan.io/testnet/contract/0.0.11382694) · [mirror](https://testnet.mirrornode.hedera.com/api/v1/contracts/0.0.11382694) |
| Source | `contracts/PQFaucet.sol`, deploy script `scripts/faucet/deploy-faucet.mjs` (key from env only) |
| Deploy tx | [`0x8cb5f32c…1698`](https://hashscan.io/testnet/transaction/0x8cb5f32cf5de68a5fc4b2da3d67bff0bb007a742e8d48a1c345fb94cfd541698) |
| QVUSD association | [`0xe3014417…1417`](https://hashscan.io/testnet/transaction/0xe30144175c5262e5708ba3fa97ff11daa258f827874423031e10e3ed93881417) |
| Per claim | 0.5 HBAR and 10 QVUSD to the new wallet, 50 QVUSD of credit into PQSpendGate `0.0.11380194`, plus a 2 HBAR gas rebate to the desk that sent the call |
| Hard ceilings in the code | 2 HBAR and 100 QVUSD per claim, 3 HBAR rebate, 500 claims a day; current setting 150 a day |
| Once per wallet | `claimed[address]` is set on chain; a second claim reverts with `claimed` |
| Who may call `claim` | only the `desk` address (the operator, `0.0.10015230`); anyone else reverts with `desk` |
| Guardians | `0.0.10015230` (operator), `0.0.11353312`, `0.0.11353344` (owner test wallets) |
| Pause | any one guardian |
| Unpause, change desk, change amounts, replace a guardian, withdraw | **2 of 3 guardians**, each sending the same arguments; one guardian cannot approve twice |
| Machine-readable | `/papers/faucet.json`, `GET /api/onboard?faucet=1` (live balance, claims, runway) |

**What the contract does not do.** It does not verify ML-DSA-65 (Hedera has no lattice precompile). The desk checks the wallet's `personal_sign` and the lattice signature off chain, then calls `claim(user, pkHash)`. The contract adds what the operator alone could not promise: one claim per address, a daily cap, ceilings it cannot exceed, and a pause that the owner's wallets can pull without the operator.

**Old path kept.** `QVITRN_ONBOARD_SOURCE=operator` restores the earlier atomic transfer from the operator account (additive mode). The default is `faucet`.

## Balance and runway

Live on 9 Nov 2026, 21:55 IST, after all runs below: **1,531.89 HBAR and 988,240 QVUSD, 35 claims, not paused.** Each set-up takes 2.5 HBAR (0.5 to the wallet, 2 rebate) and 60 QVUSD, so HBAR is the limit: **about 612 more set-ups**; the QVUSD would last about 16,000. The 2 HBAR rebate covers the desk's gas for the call (about 1.9 HBAR at a 1.7M gas limit, most of it Hedera's lazy account creation and token auto-association). Over the 21-claim stress run the operator's HBAR changed by +0.04.

## Funding

| From | Amount | Tx |
|---|---|---|
| `0.0.11353312` (owner test wallet) | 600 HBAR | [`0x9dfa5a48…1c1a`](https://hashscan.io/testnet/transaction/0x9dfa5a480202aec0951eb99154da85bbe24c1fd299681aa98d9a11d0df201c1a) |
| `0.0.11353312` | 10,000 QVUSD | [`0.0.11353312@1794239178.549934144`](https://hashscan.io/testnet/transaction/0.0.11353312@1794239178.549934144) |
| `0.0.11353344` (owner test wallet) | 400 HBAR | [`0x20c5a0c7…5c76`](https://hashscan.io/testnet/transaction/0x20c5a0c74698113af15559ea4655640ec71759aa37f01c083e173a4fc5bc5c76) |
| `0.0.11367831` (owner test wallet) | 600 HBAR | [`0xf49fa1e7…4461`](https://hashscan.io/testnet/transaction/0xf49fa1e7b0e2bd26bc59ff91e4f7d4d5966c9de16bcb0dbbc7078e96c64f4461) |
| Retired ServicePass (below) | 980,000 QVUSD and leftover test-wallet HBAR | `faucet-evidence/servicepass-retire.json` |
| Two superseded test deploys (below) | 340 QVUSD and 3.5 HBAR | `faucet-evidence/withdraw-log.json` |

**More QVUSD cannot be minted from here.** The QVUSD supply key is a 2-of-2 threshold key: the operator key plus the key of `0.0.10729772`, which this desk does not hold. Minting is an owner decision.

## Retiring the old ServicePass `0.0.11377253`

The ServicePass contract (10,000 QVUSD once per address) has no owner, pause or withdraw function. To take it out of use, all 98 remaining one-time claims were made by operator, owner, desk-test and e2e test accounts, and each 10,000 QVUSD was forwarded to PQFaucet (memo `qvitrn/retire-servicepass -> PQFaucet`). **ServicePass now holds 0 QVUSD** ([mirror](https://testnet.mirrornode.hedera.com/api/v1/accounts/0.0.11377253/tokens?token.id=0.0.11345194)). Example: claim [`0.0.11382061@1794239478.256955719`](https://hashscan.io/testnet/transaction/0.0.11382061@1794239478.256955719), forward [`0.0.11382061@1794239551.626297469`](https://hashscan.io/testnet/transaction/0.0.11382061@1794239551.626297469). All 98 claim and forward ids: [`faucet-evidence/servicepass-retire.json`](faucet-evidence/servicepass-retire.json). The operator topped each claiming test wallet up to about 0.3 HBAR for gas; the leftover HBAR was swept to the faucet.

`/papers/service-pass.json` now says `deprecated: true, supersededBy: 0.0.11382694`; `POST /api/pass` answers 410; the claim button stays hidden.

## Superseded test deploys (emptied)

| Contract | Why replaced | Emptied by 2-of-3 withdraw |
|---|---|---|
| `0.0.11382663` | sent gate credit to the gate's long-zero address, which HTS refuses (INVALID_ALIAS_KEY) | [`0x4f90614f…`](https://hashscan.io/testnet/transaction/0x4f90614fed0f03c10dc36c1e6d14a689fe3698291f63dc58bbd8bacdc6f8a80a) (operator) + [`0x3b6c01f4…`](https://hashscan.io/testnet/transaction/0x3b6c01f4e7b97675ef5419aaf19e62ff55b64b1a6723235d70f741e45b696558) (`0.0.11353312`) |
| `0.0.11382682` | no gas rebate, so the operator paid about 1.9 HBAR per claim | [`0x81e7315c…`](https://hashscan.io/testnet/transaction/0x81e7315c0b2ba480d24dd9dc56afb51c68067d47be3c31b6aa48df3261aee33d) (operator) + [`0x4eb4704c…`](https://hashscan.io/testnet/transaction/0x4eb4704c8b67010d11da59432af0991e9f23fef7a1024019f0d0fc41bbd75edd) (`0.0.11353312`) |

Each withdraw executed only on the second guardian's approval, which is itself evidence for the 2-of-3 rule.

## Guard checks on the live contract

| Check | Result | Tx |
|---|---|---|
| `claim` from a non-desk account | reverted `desk` | – (rejected in simulation, no tx sent) |
| `pause` from a non-guardian | reverted `guardian` | – |
| Operator alone approves a withdraw (1 HBAR + 1 QVUSD to itself) | recorded, **not executed** | [`0x16de319d…`](https://hashscan.io/testnet/transaction/0x16de319d4ce482ab163bf6d8bea2cb792e32b17fafaae36c7608b7e53d63d16d) |
| Operator approves the same withdraw again | reverted `twice` | – |
| Owner wallet `0.0.11353312` pauses | paused | [`0x546f41ac…`](https://hashscan.io/testnet/transaction/0x546f41ace56fd152e26141d6eb4789a101272f0ff1d4d230c0b8437b2bcfd29c) |
| Claim while paused | reverted `paused` | – |
| Unpause, approval 1 (`0.0.11353312`) | still paused | [`0x27639cb9…`](https://hashscan.io/testnet/transaction/0x27639cb9eda9f70ac74ee61ca500bfbdc78b860e6d790ef16022a1fa9b8a39c2) |
| Unpause, approval 2 (`0.0.11353344`), operator not involved | unpaused | [`0x96575f79…`](https://hashscan.io/testnet/transaction/0x96575f79add92c5eaea2abca8ec68913b6f97c00bed6a412a95adf0b38da7e1b) |

Rows without a tx were rejected by the node's gas estimate with the revert reason shown; nothing was sent.

The 1-of-3 operator withdraw approval above stays open on chain. It can never execute unless a second guardian sends the identical arguments.

## Live runs on the faucet build (9 Nov 2026, IST)

- /start 24/24 and sidebar pages 30/30, each with a fresh MetaMask wallet funded by a faucet claim: see `E2E-REPORT.md`, section "Faucet build".
- 20-wallet stress (`scripts/e2e/stress-faucet.mjs`, 21:54 IST): 20/20 set up in parallel in 8.2 s; the mirror shows all 20 funding transactions as `CONTRACTCALL` on `0.0.11382694` (0 operator transfers); a second set-up of each wallet sent nothing; a direct second `claim` for each of the 20 reverted `claimed`; five parallel set-ups of one more wallet produced exactly one claim ([`0.0.10015230@1794241491.128204635`](https://hashscan.io/testnet/transaction/0.0.10015230@1794241491.128204635)). `totalClaims` rose by exactly 21. Raw: [`faucet-evidence/live-stress.json`](faucet-evidence/live-stress.json).

## Still open (owner decisions)

1. Minting more QVUSD needs the key of `0.0.10729772` (the second half of the supply key).
2. The two non-operator guardians are owner test wallets. For real separation they should be keys held by different people or devices.
3. PQSpendGate `0.0.11380194` is immutable, so its desk and treasury stay the operator. Bind, credit and spend need the operator key, and the backup desk covers faucet calls only. Moving those needs a gate v2 and a credit migration.
4. The material and side topics have the operator's submit key, so seals and receipts need the operator key.
5. Desk demo services still pay small amounts from the operator float (300 QVUSD; anything above it is swept to the faucet).
6. The desk's 24-hour setup cap (120) is below the contract's 150 per UTC day. The stress runs on 9 Nov used it up until about 18:49 IST on 10 Nov.
