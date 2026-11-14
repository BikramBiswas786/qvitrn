# Testnet identifiers

Confirmed on a mirror node. No private keys.

```text
OPERATOR_ID=0.0.10015230
TOPIC_ID=0.0.11345042
TOPIC_OPEN_TX=0.0.10015230@1793995913.874353809
TOKEN_ID=0.0.11345194
TOKEN_CREATE_TX=0.0.10015230@1793996653.226916223
```

Associated payees: `0.0.10729772`, `0.0.10728892`, `0.0.10721162`, `0.0.10012977`.

Sequence 4 is a Bell-pair anchor. Sequence 5 is a caller job (`circ` is `job`).

## Added 8–9 Nov 2026

All confirmed on the testnet mirror on 9 Nov 2026. No private keys.

```text
CUSTODY_TOPIC_ID=0.0.11361992
LATTICE_CAGE_CONTRACT=0.0.11375395        # /cage, no admin key, topic seq 225
LATTICE_CAGE_WITNESS_FILE=0.0.11375403    # ML-DSA-65 signature for the sealed leaf
SERVICE_PASS_CONTRACT=0.0.11377253        # DEPRECATED 9 Nov, empty; superseded by PQFAUCET_CONTRACT. EVM 0xA0987647c54A89731831C0F2b2c6c132C7F697D4, topic seq 226
SERVICE_PASS_FUND_TX_1=0.0.10729772@1794209630.202932722   # 200,000 QVUSD
SERVICE_PASS_FUND_TX_2=0.0.10729772@1794209864.230382973   # 800,000 QVUSD
SEGWIT_WITNESS_FILE=0.0.11370755          # named by topic seq 202
STAMP_PUBLIC_FILE=0.0.11379353            # created 9 Nov 16:24 IST, seconds before stamp seq 227
```

| Item | Value |
|---|---|
| ServicePass balance | **0 QVUSD, deprecated** (9 Nov 21:23 IST): the last 98 claims were made by test accounts and forwarded to PQFaucet; ids in `faucet-evidence/servicepass-retire.json` |
| ServicePass claimers | `0.0.10721162`, `0.0.11353312`, then 98 retire claims (see FAUCET.md) |
| Cage drain by operator key | `0.0.10015230@1794197506.160784478` INVALID_SIGNATURE |
| Cage release | `0x663535eb50133f6dae947300afa27eeddf490aa5951978493247279fea7d324d` SUCCESS |
| SegWit chunk runs | seqs 207–212 (note 213), 214–219 (note 220) |
| HQC job anchor (after the runtime fix) | seq 239 |
| Desk test wallets | `0.0.11360721`, `0.0.11360722`, `0.0.11360723`, `0.0.11363363` (desk-held keys, long-zero EVM addresses) |

Junk on the main topic: seqs 204–206 are test strings ("aaaa"), not records.

## Added 9 Nov 2026 (evening): PQFaucet and two-wallet mode

Details and evidence: `docs/qvitrn/FAUCET.md`. No private keys.

```text
PQFAUCET_CONTRACT=0.0.11382694            # onboarding faucet, EVM 0x792e314ac4a5c2aaccf4c97519347af0fd7f2627
PQFAUCET_DEPLOY_TX=0x8cb5f32cf5de68a5fc4b2da3d67bff0bb007a742e8d48a1c345fb94cfd541698
PQFAUCET_ASSOCIATE_TX=0xe30144175c5262e5708ba3fa97ff11daa258f827874423031e10e3ed93881417
PQFAUCET_DESK=0.0.10015230                # only caller of claim()
PQFAUCET_GUARDIANS=0.0.10015230,0.0.11353312,0.0.11353344   # any 1 pauses; 2 of 3 for everything else
PQFAUCET_SUPERSEDED=0.0.11382663,0.0.11382682               # test deploys, emptied by 2-of-3 withdraws
PQFAUCET_GATE_EVM=0x2fe108246ebff690629837415473e39294914e61 # HISTORICAL: PQSpendGate v1 0.0.11380194, RETIRED 14 Nov 2026; current gate is v2 below
```

| Item | Value |
|---|---|
| Per claim | 0.5 HBAR + 10 QVUSD to the wallet, 50 QVUSD gate credit, 2 HBAR desk gas rebate; 150 claims a day |
| Balance (9 Nov 21:55 IST) | 1,531.89 HBAR, 988,240 QVUSD, 35 claims, about 612 set-ups of runway |
| Claim tx memo | `qvitrn/faucet-claim@1` (ContractExecute by `0.0.10015230`, gas 1,700,000) |
| Two-wallet bridge (live API run) | claim #622, resolve #623, payout `0.0.10015230@1794240282.579441955` to `0.0.11382971` |
| Two-wallet royalty (live API run) | checkpoint #624, offer #625, collect #626, payout `0.0.10015230@1794240305.199721532` |
| Two-wallet UI run | bridge #663 / #666, royalty #668 / #670 / #674 (accounts `0.0.11383103`, `0.0.11383106`) |
| QVUSD supply key | 2-of-2 threshold: operator key + key of `0.0.10729772` (not held by the desk), so no mint |

## Added 9 Nov 2026 (late): PQFaucet2, backup desk

Details: `docs/qvitrn/FAUCET.md` and `docs/qvitrn/faucet-v2/`. No private keys.

```text
PQFAUCET2_CONTRACT=0.0.11383404           # EVM 0xec7296bc15f667a4269adb768733e28751788f7d (fundGate, payOut, revoke)
PQFAUCET2_DEPLOY_TX=0x50a51e9f129d935d00137eee00fedfa5edc003d0a86d855732a68166153a23fc
PQFAUCET2_DESKS=0.0.10015230,0.0.11383399 # operator + backup desk (added 2-of-3 by owner guardians)
PQFAUCET2_GUARDIANS=0.0.10015230,0.0.11353312,0.0.11353344
PQFAUCET_V1=0.0.11382694                  # paused, 0 HBAR / 0 QVUSD (migrated to v2)
HEDERA_BACKUP_DESK_ID=0.0.11383399        # Vercel env; HEDERA_BACKUP_DESK_KEY is a sensitive env var
```

## Current as of 14 Nov 2026: gate v2, side and witness topics, swap; v1 retired

All checked on the testnet mirror on 14 Nov 2026 (topics: `admin_key` null, not deleted; contracts: not deleted). No private keys.

```text
PQSPENDGATE2_CONTRACT=0.0.11384074          # CURRENT spend gate, EVM 0x276c25d2a7aa3c6c95c8d86027da8f1d854f28da, deploy tx 0x53d749d4d2193bc52c44b0290815cfed3775ac9bead8171a1d392d2c67fe99b7 (docs/qvitrn/gate-v2/deployed.json)
PQSPENDGATE2_LIMITS=maxPerSpend 5, maxPerDay 60; treasury PQFaucet2 0.0.11383404
SIDE_TOPIC_ID=0.0.11384090                  # CURRENT side topic (onboard, spend), no admin key, submit key 1 of [operator, backup desk]; tx 0.0.10015230@1794246933.435347144
WITNESS_TOPIC_ID=0.0.11384804               # CURRENT seal witness (MATERIAL_TOPIC_ID in src/lib/qvitrn/constants.ts), memo q-vitrn/witness@1, no admin key
LEGACY_MATERIAL_TOPIC_ID=0.0.11381220       # earlier witness topic; seals on it still verify; its admin key (2 of 3) cannot be removed
HBAR_QVUSD_SWAP_CONTRACT=0.0.11389755       # HbarQvusdSwap (contracts/HbarQvusdSwap.sol), EVM 0x8b9c956C0e55a11A3219A7067802DA3eCf827993, fixed rate, not an AMM (public/papers/hbar-swap.json)
PQSPENDGATE_V1=0.0.11380194                 # RETIRED 14 Nov 2026 12:30-12:42 IST: totalCredit 0, QVUSD 0, credit() needs backing so it cannot hold credit again (docs/qvitrn/gate-v2/V1-RETIRED.md)
```

Older records (evidence JSON under `docs/qvitrn/seal-runs/` and `docs/qvitrn/final-round/`) name gate `0.0.11380194` and side topic `0.0.11380093`: they are what the site returned at the time and are kept as recorded.
