# Post-quantum spend guard (approve-before-spend)

Innovation build from the 2026 research shortlist ("approve before you spend"). Live routes: `/guard` and `POST /api/guard`.

## What it is

A Hedera account registers an **ML-DSA-65 public key**. The topic holds only the binding under domain `q-vitrn/guard@1`:

```text
q-vitrn/guard@1
{accountId}
{pkSha384}
{nonce}
```

(The full 1,952-byte public key stays off-ledger; the topic records its SHA-384.)

Every spend through the desk builds a canonical intent:

```text
q-vitrn/guard-spend@1
{cageId}
{to}
{amount}
{tokenId}
{nonce}
{expiry}
```

The server verifies an ML-DSA-65 signature over that intent **before** it will `ScheduleCreate` a classical QVUSD transfer. The receipt (spend hash + binding) is written to topic `0.0.11345042`. Classical funds sit in a **2-of-2** (operator + user ECDSA) cage, so a single classical key cannot move them.

## What it is not

- Not a Hedera-native post-quantum account key (those are still ECDSA / Ed25519 on testnet).
- Not a stamp mint. `provesHardware` stays false. `qrng` stays false.
- A `classicalOnly` prepare is always refused.

## API

| op | Purpose |
| --- | --- |
| `register` | Anchor accountId + pkSha384 |
| `open` | Create 2-of-2 cage (desk-test may pass outside ECDSA with `GUARD_ALLOW_OUTSIDE_KEY=1`) |
| `fund` | Fund cage with QVUSD from operator |
| `message` | Canonical spend text + messageHex to sign |
| `prepare` | Verify ML-DSA; optional ScheduleCreate |
| `verify` | Read a guard registration or spend receipt by sequence |

## Stranger check

```bash
node scripts/verify.mjs guard <sequence>
```

## Honesty

Desk-held ECDSA cosigns are labelled **tested (desk-held test key)**. Do not treat them as an outside wallet.
