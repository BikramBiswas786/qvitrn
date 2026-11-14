# Q-VITRN, property by property

**The short version.** Most post-quantum effort today lives at the protocol layer: new chains, new account types, long roadmaps. Q-VITRN works at the application layer. It seals your files with NIST post-quantum signatures right now, on an existing public ledger, and anyone can check the result from the public mirror without trusting us. What you can run today on Hedera testnet:

- **Seal every byte** of up to 4,096 files under one ML-DSA-65 (FIPS 204) signature: 4,096 files in 26.8 s, 5 files in about 4.3 s (recorded testnet runs).
- **Check it without us:** the reference `verify.mjs` passed with this website blocked.
- **Built to be cheap:** about $0.009 per seal at Hedera's published fees (our arithmetic, an estimate).
- **Labels that don't oversell:** every claim links to a mirror record, with `provesHardware=false` and `qrng=false`.

Where typical approaches are ahead of us (mainnet, audits, users, funding) is spelled out below.

**As of:** 14 November 2026 (Asia/Calcutta).
**How to read this page:** the columns are generic categories, not named companies. "Typical" means the common pattern in that category; individual products vary, so check any product you're weighing against these properties yourself.
**Ground rules:** Q-VITRN is **Hedera testnet only**, uses **classical post-quantum cryptography** (software, not quantum hardware), and carries `provesHardware=false` and `qrng=false`.

**Q-VITRN live evidence**
- Desk: https://qvitrn.vercel.app
- Guide with screenshots: https://qvitrn.vercel.app/guide
- Topic on the public mirror: https://hashscan.io/testnet/topic/0.0.11345042
- Token QVUSD: `0.0.11345194` · Operator: `0.0.10015230`

---

## Property matrix

| Property | Classical file timestamp / notary | Protocol-level post-quantum chain | Typical seed backup | Hosted mailbox / centralized login | **Q-VITRN (testnet)** |
| --- | --- | --- | --- | --- | --- |
| Post-quantum signature on your file | Usually no (classical signatures) | Signs transactions, not your files | No | Usually no | **Yes.** ML-DSA-65 by default, with optional ML-DSA-87 + SLH-DSA category-5 desks |
| Check without trusting the operator | Often requires the provider | Yes, on that chain | n/a | No | **Yes.** `verify.mjs` reads the public mirror only |
| Works on an existing public ledger today | Varies | Requires that chain | n/a | n/a | **Yes**, on Hedera testnet |
| Many files, one signature | Varies | n/a | n/a | n/a | **Yes.** Up to 4,096 files per batch |
| File stays private | Varies | n/a | n/a | Provider holds your data | **Yes.** The receipt sends only SHA-384 fingerprints, and the vault encrypts in your browser |
| Hybrid key wrap (lattice plus classical) | Rare | Varies | No | Varies | **Yes.** ML-KEM-768 + X25519 in the vault; ML-KEM-1024 + P-384 + X25519 in the lab |
| Split recovery with helpers | n/a | Varies | One level of shares | Account reset by the provider | **Lab:** two-level 2-of-3 × 2-of-3, claimant-bound releases, and pad + beacon + witness |
| Mainnet, audits, user base | Often yes | Often yes | Often yes | Yes | **Not yet.** Testnet only, no published third-party audit, no named users |

---

## What Q-VITRN ships today (testnet)

Interactive desk pages for stamp, batch, rollup, job, relay, escrow, tescrow, tthreshold, ladder, custody, migrate, guard, job batch, attest, auction2, bridge fraud, and royalty gate. Mirror-anchored ML-DSA-65 seals. Falcon hybrid modes on /stamp and /ladder. A zkVM core STARK on the job-batch path. An Ajtai/SIS accumulator. An ML-KEM custody pack. Checkpoint-gated royalty and optimistic bridge-fraud flows with tiny QVUSD amounts. A user guide with screenshots.

**Sources:** https://qvitrn.vercel.app/guide · https://hashscan.io/testnet/topic/0.0.11345042 · repo docs under `docs/qvitrn/`.

### Hedera (the ledger Q-VITRN runs on)
Hedera already hashes with SHA-384. Its account and network signatures are still classical, and its own post-quantum key type is on its roadmap. Q-VITRN adds post-quantum seals at the application layer on Hedera **testnet**. That complements Hedera's protocol migration; it does not replace it.
**Source:** https://hedera.com/blog/post-quantum-cryptography-and-blockchain/

---

## Where typical approaches are ahead today

1. **Mainnet and users.** Established chains, notaries, and hosted services run in production with real users. Q-VITRN is testnet only.
2. **Audits.** Many established products publish third-party audits. Q-VITRN has none published yet.
3. **Protocol integration.** A native post-quantum account type protects a whole chain, which an application desk can't do.

## Where Q-VITRN stands out (still testnet)

1. **Runs, doesn't just describe.** An operable desk with mirror-linked receipts.
2. **Many modes, one topic.** ML-DSA-65, Falcon hybrids, a zkVM STARK, an Ajtai accumulator, ML-KEM custody, threshold demos, and royalty and bridge-fraud prototypes, all additive.
3. **Plain labels.** `signerType`, `provesHardware=false`, `qrng=false`, and no locked-value claims.
4. **Hedera-native evidence trail** you can replay from the mirror.

## Roadmap

Mainnet deployment → independent audits → FIPS 206 (Falcon) once the standard is final → compressed proofs → a ZK lattice accumulator → threshold ML-DSA in production, beyond desk multi-sig. Until then, everything above is testnet work.

---

## Mirror sequences to cite (examples from this build window)

| Seq | What |
| --- | --- |
| 122 | zkVM core STARK path |
| 117–120 / 123 | Falcon hybrid stamps |
| 121 | Ajtai/SIS accumulator |
| 125–128 | Royalty gate + bridge fraud (fresh wallet D) |
| 129–132 | Same flows (used wallet A) |
| 137–140 | Later royalty/bridge re-runs during screenshot capture |

Always re-check https://hashscan.io/testnet/topic/0.0.11345042 before citing a seq.
