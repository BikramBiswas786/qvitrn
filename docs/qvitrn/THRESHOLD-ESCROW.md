# Threshold post-quantum escrow (tescrow)

Innovation build from the 2026 research shortlist. Live routes: `/tescrow` and `POST /api/tescrow`.

## What it is

An **N-of-M ML-DSA-65 approval policy**. Each of M parties registers an ML-DSA-65 public key. A release requires **k independent** ML-DSA-65 signatures over a canonical, versioned message:

```text
q-vitrn/tescrow@1
{policyId}
{cageId}
{beneficiary}
{amount}
{tokenId}
{nonce}
```

The server verifies each signature with FIPS 204 ML-DSA-65. The set of accepted signatures is hashed (SHA-384) and written to topic `0.0.11345042`. Only after that quorum verifies does the desk `ScheduleCreate` a classical QVUSD transfer out of the cage.

## What it is not

**This is multi-signature aggregation, not a true lattice threshold scheme.**

A true threshold ML-DSA would let parties hold key shares of one joint public key and produce a single compact signature. That is active research (see ePrint-style 2025/2026 threshold Dilithium / ML-DSA work such as the frontier notes in the research Page "Q-VITRN: 2026 research frontier"). Q-VITRN's MVP verifies k separate signatures and commits their digest. Do not describe it as "threshold ML-DSA" without that caveat.

Classical Hedera account keys remain ECDSA/Ed25519. The cage that holds QVUSD is a **classical 2-of-2** (operator + outside ECDSA). The PQ quorum gates whether the operator will schedule a release; the outside ECDSA key must still `ScheduleSign`.

## API

| op | Purpose |
| --- | --- |
| `register` | Validate parties + k; return `policyId` |
| `message` | Return canonical release text + `messageHex` to sign |
| `release` | Verify quorum; optional `schedule:true` anchors + ScheduleCreate |
| `verify` | Read a tescrow anchor by topic sequence |

## Stranger check

```bash
node scripts/verify.mjs tescrow <sequence>
```

## Honesty flags

- `provesHardware` stays false (unchanged).
- `qrng` stays false (unchanged).
- The stamp route still does not mint.
- Desk-held ECDSA cosigns are logged as **tested (desk-held key)**, never as stage-live.
