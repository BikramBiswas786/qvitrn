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
SERVICE_PASS_CONTRACT=0.0.11377253        # /start, EVM 0xA0987647c54A89731831C0F2b2c6c132C7F697D4, topic seq 226
SERVICE_PASS_FUND_TX_1=0.0.10729772@1794209630.202932722   # 200,000 QVUSD
SERVICE_PASS_FUND_TX_2=0.0.10729772@1794209864.230382973   # 800,000 QVUSD
SEGWIT_WITNESS_FILE=0.0.11370755          # named by topic seq 202
STAMP_PUBLIC_FILE=0.0.11379353            # created 9 Nov 16:24 IST, seconds before stamp seq 227
```

| Item | Value |
|---|---|
| ServicePass balance (9 Nov) | 980,000 QVUSD, 98 claims of 10,000 left |
| ServicePass claimers | `0.0.10721162`, `0.0.11353312` |
| Cage drain by operator key | `0.0.10015230@1794197506.160784478` INVALID_SIGNATURE |
| Cage release | `0x663535eb50133f6dae947300afa27eeddf490aa5951978493247279fea7d324d` SUCCESS |
| SegWit chunk runs | seqs 207–212 (note 213), 214–219 (note 220) |
| HQC job anchor (after the runtime fix) | seq 239 |
| Desk test wallets | `0.0.11360721`, `0.0.11360722`, `0.0.11360723`, `0.0.11363363` (desk-held keys, long-zero EVM addresses) |

Junk on the main topic: seqs 204–206 are test strings ("aaaa"), not records.
