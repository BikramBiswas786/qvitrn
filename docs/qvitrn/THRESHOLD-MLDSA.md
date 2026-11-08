# True threshold ML-DSA (Relayer-TSaaS)

Innovation build from the 2026 research shortlist. Live routes: `/tthreshold` and `POST /api/tthreshold`.

## What it is

A **T-of-N threshold ML-DSA-44** policy. Parties hold **replicated secret shares** of one joint public key (Mithril / ePrint 2026/013, open crate `threshold-ml-dsa` 0.5.1). Any T parties run a 3-round protocol and produce **one** FIPS 204 ML-DSA-44 signature. That signature verifies with an unmodified verifier — including `@noble/post-quantum` `ml_dsa44.verify`.

The desk is a **relayer only**:

1. Parties (or the local CLI orchestrator) run rounds.
2. Each public round digest can be posted with `op: "round"` (hashed to topic `0.0.11345042`).
3. `op: "release"` checks `ml_dsa44.verify` over the canonical release message, anchors the rounds root, then `ScheduleCreate`s a classical QVUSD transfer.

Canonical release message:

```text
q-vitrn/tthreshold@1
{policyId}
{cageId}
{beneficiary}
{amount}
{tokenId}
{nonce}
```

## What it is not

- **Not ML-DSA-65 threshold.** Open FIPS-204-compatible threshold signing today is ML-DSA-44 only (`threshold-ml-dsa` / Mithril). Quorus (USENIX 2026) code is restricted on Zenodo; TALUS/Pulsar public tree was not available for this build. Extending Mithril parameters to ML-DSA-65 is out of scope here.
- **Not** the `/tescrow` multi-signature MVP (that still collects k independent ML-DSA-65 signatures).
- Not a Hedera-native PQ account key. Classical funds sit in a 2-of-2 ECDSA cage; the threshold signature gates whether the operator will schedule.
- `provesHardware` stays false. `qrng` stays false. The stamp route does not mint.

## Local CLI

```bash
cd native/threshold-mldsa-cli && cargo build --release
cp target/release/qvitrn-threshold-mldsa ../../scripts/bin/
qvitrn-threshold-mldsa keygen --t 2 --n 3 --out /tmp/tt
# sign-json on stdin: { pkHex, shareHex[], active, messageHex }
```

Shares never go to the desk API. Only public digests and the final signature do.

## Papers

- ePrint 2026/013 / USENIX Security 2026 line: Mithril threshold ML-DSA (Celi et al.)
- Quorus (Bienstock et al., USENIX Security 2026 / NIST TCall PW01): MPC-friendly threshold ML-DSA; research code restricted
- TALUS (Kao & Chang, arXiv:2603.22109, 2026): FIPS-204-exact threshold ML-DSA via boundary clearance; public package incomplete at build time

## Stranger check

```bash
node scripts/verify.mjs tthreshold <sequence>
```

## Honesty labels

Desk-held ECDSA cosigns: **tested (desk-held test key)**.
