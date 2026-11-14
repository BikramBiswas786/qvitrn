# Q-VITRN vs blockchain post-quantum projects

**The short version.** Much of the post-quantum work in the matrix below happens at the protocol level: new chains, new account types, or roadmaps. Q-VITRN works at the application level instead: it seals your files with NIST post-quantum signatures now, on an existing public ledger, and lets anyone verify them from the mirror without trusting us. What you can try today on Hedera testnet:

- **Seal every byte** of up to 4,096 files with one ML-DSA-65 (FIPS 204) signature: 4,096 files in 26.8 s, 5 files in about 4.3 s (recorded testnet runs).
- **Verify with no server of ours:** the reference `verify.mjs` passed with this website blocked.
- **Low cost by design:** about $0.009 per seal at Hedera's published fees (our arithmetic, an estimate).
- **Honest by default:** every claim links to a mirror record; `provesHardware=false`, `qrng=false`.

Where others are ahead (mainnet, audits, users, capital) is listed plainly below.

**As of:** 12 November 2026 (Asia/Calcutta). The date line moved with the desk. The rows below were not re-fetched on that day.  
**Method:** Public pages fetched or search-cited this session. Funding is only listed when a public source states a figure; otherwise **unknown**.  
**Honesty rules:** No “first” claims unless a cited source proves exclusivity. Q-VITRN is **Hedera testnet only**, **quantum-resistant (classical PQ crypto)**, and **not quantum hardware** (`provesHardware=false`, `qrng=false`).

**Q-VITRN live evidence**
- Desk: https://qvitrn.vercel.app  
- Guide + screenshots: https://qvitrn.vercel.app/guide  
- HCS topic (mirror): https://hashscan.io/testnet/topic/0.0.11345042 (messages through seq ≥140 this session)  
- Token QVUSD: `0.0.11345194` · Operator: `0.0.10015230`  
- Public funding raise: **unknown** (bootstrapped desk; no public VC/token raise found this session)

---

## Capability matrix (honest)

| Project | Mainnet PQ shipped? | Testnet PQ? | Algorithms (public) | Threshold PQ | STARK / ZK of PQ sigs | Hybrid modes | ML-KEM custody | Public funding (cited) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **Q-VITRN** | No (Hedera testnet desk) | Yes — HCS anchors + QVUSD | ML-DSA-65 default; Falcon hybrids; SLH paths; Ajtai/SIS acc; SP1 core STARK; ML-KEM custody pack | Research: tescrow (k-of-n ML-DSA-65 multi-sig) + threshold ML-DSA-44 demo | SP1 guest STARK (core, not Groth16) on job-batch path | Falcon∧ML-DSA / Falcon∧SLH on /stamp /ladder | Yes (custody topic) | unknown |
| **QRL** | Yes — XMSS PoW mainnet since 2018 | QRL 2.0 Testnet V2 (ML-DSA-87) | XMSS (1.x); ML-DSA-87 (2.0 testnet); ML-KEM/Falcon in libs | Weighted threshold multisig (1.x docs) | Planned ZK-STARKs (roadmap, not shipped) | Crypto-agile address format | EMS groundwork Dilithium+Kyber | unknown (foundation ops; no single VC figure verified here) |
| **Algorand** | Yes — Falcon state proofs (2022); Falcon txs / native Falcon-1024 accounts (2025–2026) | Yes | Falcon / FN-DSA line | Not claimed as lattice threshold | State proofs SNARK-friendly (docs) | LogicSig Falcon then native accounts | unknown | Foundation holdings published (e.g. Q1 2026 transparency: ~$37.9M USD investments + ~1.08B ALGO) |
| **Ethereum** | No L1 PQ sigs | PQ interop **devnets**; research | leanXMSS + leanVM (CL research); AA for sig agility (EIP-8141) | Research / AA multisig elsewhere | leanVM SNARK aggregation research | Planned hybrid/agility via AA | N/A at L1 | EF PQ work funded (ESP grants; “million dollars” PQ bounties mentioned in EF talks — treat as EF-scale, not a single raise) |
| **Solana** | App-level: Winterwallet / Winternitz vault programs (opt-in) | Yes | WOTS/Winternitz (app); Falcon selected for protocol roadmap (conditional) | unknown | unknown | Protocol roadmap conditional | unknown | Solana Foundation treasury **unknown** here; Blueshift raise **unknown** |
| **Bitcoin** | No | N/A (draft BIPs) | BIP-360 P2MR (no PQ sigs yet); SHRINCS draft separate | N/A | N/A | Future hybrid discussed (Coinbase note) | N/A | N/A (protocol) |
| **Cardano** | No | Research / CPS | CPS-0027 / CPS-0030 problem statements; Mithril still classical BLS | Mithril classical; PQ Mithril not shipped | EC ZK work; PQ aggregation not shipped | unknown | unknown | Catalyst / IOG funding **unknown** as a PQ-specific figure |
| **Aptos** | No (proposal) | Research / AIP | AIP-137: optional SLH-DSA-SHA2-128s | unknown | unknown | Possible hybrid with Ed25519 | unknown | Aptos Labs/Foundation funding **unknown** here |
| **Sui** | Vault target 2026; native ML-DSA accounts targeted Q1 2027 (blog) | Research / early | ML-DSA-65 accounts; SLH-DSA vaults (blog) | unknown | unknown | Discussed | unknown | Mysten / Sui Foundation funding **unknown** here |
| **Quranium** | Claimed Feb 2025; independent scorecards still flag weak mainnet telemetry | Active claims | SLH-DSA / SPHINCS+ family (project materials) | unknown | unknown | unknown | unknown | Animoca Brands investment (Jun 2025, amount **unknown** in sources checked) |
| **Naoris** | Claimed Apr 2026 L1 mainnet | — | NIST PQC (project/press) | unknown | unknown | unknown | unknown | Undisclosed strategic round Jan 2026 (amount **unknown**) |
| **Abelian** | Claims lattice mainnet since Apr 2022 | — | Dilithium-inspired + Kyber-inspired (project materials) | unknown | unknown | unknown | Kyber-inspired KEM claimed | ~$3M led by Draper Dragon (project Medium) |
| **QANplatform** | Mainnet targeted 2026; audits in 2025 | Testnet / rebases | ML-DSA (project materials) | unknown | unknown | EVM-compatible claims | unknown | ~$15M MBK Holding (Dec 2023 PR); ~$17.8M total (PitchBook-class summaries) |
| **Hedera (protocol)** | No PQ user/network sigs yet | Roadmap only | SHA-384 hashes already; Falcon/FN-DSA preferred for sigs; ML-DSA fallback; PQ TLS planned | Future | N/A | Hybrid Ed25519+FN-DSA for events planned | Future HAPI key type ~2027 | Hedera treasury / council **unknown** as PQ budget |
| **Cellframe** | Mainnet claimed Jul 2023 | — | Multi-algorithm PQ stack (project materials) | unknown | unknown | Multi-algorithm | unknown | $900k venture round Mar 2021 (project blog) |

---

## Project notes (shipped facts + sources)

### Q-VITRN (this desk)
**Shipped (testnet):** Interactive desk pages for stamp/batch/rollup/job/relay/escrow/tescrow/tthreshold/ladder/custody/migrate/guard/jobbatch/attest/auction2/bridge-fraud/royalty-gate; mirror-anchored ML-DSA-65; Falcon hybrid modes; SP1 core STARK; Ajtai/SIS accumulator; ML-KEM custody pack; checkpoint-gated royalty + optimistic bridge fraud with tiny QVUSD; user guide with screenshots.  
**Ahead of many roadmaps on:** working hybrid Falcon paths, desk-held threshold demos, STARK-gated job batch, ML-KEM custody evidence, operable research UIs with Hashscan links.  
**Behind:** no mainnet, no third-party audit published, no large user base, no protocol consensus change, no quantum hardware.  
**Sources:** https://qvitrn.vercel.app/guide · https://hashscan.io/testnet/topic/0.0.11345042 · repo docs under `docs/qvitrn/`.

### QRL — Quantum Resistant Ledger
**Shipped:** XMSS PoW mainnet since June 2018; multi-year continuous operation; QRL 2.0 Testnet V2 with ML-DSA-87 (Q1 2026); audits in progress (~60% on roadmap).  
**Ahead of Q-VITRN:** real mainnet history, wallets/hardware, audits underway, chain users.  
**Sources:** https://www.theqrl.org/roadmap/ · https://www.theqrl.org/blog/celebrating-8-years/ · https://qrl.foundation/contacts

### Algorand
**Shipped:** Falcon-signed State Proofs on mainnet (2022); Falcon transaction demos (2025); native Falcon-1024 accounts with v5.0.0 (Aug 2026 materials).  
**Ahead of Q-VITRN:** production L1 PQ at protocol scale, large ecosystem, published foundation holdings.  
**Sources:** https://algorand.co/learn/how-algorand-uses-post-quantum-signatures · https://algorand.co/blog/technical-brief-quantum-resistant-transactions-on-algorand-with-falcon-signatures · https://algorand.co/algorand-foundation/transparency

### Ethereum
**Shipped:** Research + PQ interop **devnets**; EF Post-Quantum Security team (Jan 2026); roadmap toward ~2029 core infra. No L1 PQ account signatures on mainnet.  
**Ahead of Q-VITRN:** unmatched research depth, client diversity, funding scale.  
**Behind Q-VITRN (narrowly):** no end-user PQ seal desk with mirror receipts today.  
**Sources:** https://ethereum.org/roadmap/security/quantum-resistance/ · https://pq.ethereum.org/ · https://esp.ethereum.foundation/applicants

### Solana (protocol + Winterwallet / Winternitz)
**Shipped:** Opt-in Winternitz/WOTS vaults/wallets on mainnet (Blueshift Winterwallet; other Winternitz program claims). Protocol Falcon adoption is **conditional** roadmap language.  
**Ahead of Q-VITRN:** mainnet funds behind hash-based OTS; Foundation roadmap published.  
**Sources:** https://solana.com/news/quantum-readiness · https://blueshift.gg/research/quantum-proofing-solana · https://winternitz.io/

### Bitcoin (BIP-360 / P2QRH → P2MR)
**Shipped:** Draft BIP only. P2MR removes Taproot key-path exposure; **does not** add PQ signatures.  
**Sources:** https://news.bitcoin.com/bitcoins-draft-bip-360-introduces-p2mr-in-push-toward-quantum-resistance/ · https://www.coinbase.com/blog/working-together-on-btc-post-quantum-readiness

### Cardano
**Shipped:** CPS problem statements (CPS-0027, CPS-0030); no mainnet PQ signatures. Mithril remains classical BLS.  
**Sources:** https://cips.cardano.org/cps/CPS-0027 · https://cips.cardano.org/cps/CPS-0030 · https://cardanofoundation.org/contact

### Aptos / Sui
**Aptos:** AIP-137 proposes optional SLH-DSA accounts — proposal stage. Source: https://github.com/aptos-foundation/AIPs/blob/main/aips/aip-137-post-quantum-aptos-accounts-via-slh-dsa-sha2-128s.md  
**Sui:** Public blog chooses ML-DSA-65 + SLH-DSA vaults with 2026–2027 targets. Source: https://blog.sui.io/making-sui-quantum-ready (redirects from sui.io paths).

### Quranium / Naoris / Abelian / QANplatform / Cellframe
Treat marketing mainnet claims carefully; prefer explorers and independent scorecards.
- **Quranium:** Mainnet announcement Feb 2025 (The Quantum Insider); Animoca investment Jun 2025; LayerQu/QRI still skeptical on mainnet telemetry. https://thequantuminsider.com/2025/02/13/quranium-officially-launches-its-mainnet/ · https://www.quranium.org/
- **Naoris:** Mainnet press Apr 2026; undisclosed Jan 2026 round. https://thequantuminsider.com/2026/04/01/naoris-protocol-launches-mainnet-introducing-post-quantum-layer-1-blockchain/
- **Abelian:** Lattice mainnet claims since 2022; ~$3M Draper Dragon. https://www.pqabelian.io/milestones · https://pqabelian.medium.com/announcing-our-partnership-and-leading-investor-draper-dragon-20fc61f4dd4e
- **QANplatform:** $15M MBK (2023 PR); mainnet targeted 2026 after audits. https://www.prnewswire.com/news-releases/qanplatform-signs-15m-vc-deal-for-its-quantum-resistant-layer-1-blockchain-302005133.html
- **Cellframe:** Mainnet Jul 2023 claim; $900k (2021). https://cellframe.net/blog/cellframe-network-post-quantum-encryption-and-decentralized-app/ · https://cellframe.net/blog/cellframe-completes-900k-venture-round/

### Hedera (host of Q-VITRN)
**Shipped:** SHA-384 hashing (PQ-relevant); **no** PQ account/network signatures on mainnet yet. April 2026 blog: Falcon/FN-DSA preferred, hybrid event signing, user PQ key type targeted ~2027 (ML-DSA fallback).  
**Q-VITRN relation:** application-layer PQ on Hedera **testnet** HCS/HTS — complements, does not replace, Hedera’s protocol migration.  
**Source:** https://hedera.com/blog/post-quantum-cryptography-and-blockchain/

---

## Where competitors are clearly ahead of Q-VITRN

1. **Mainnet & users** — QRL (since 2018), Algorand Falcon at protocol scale, Solana opt-in WOTS vaults, Cellframe/Abelian/Naoris/Quranium claims with varying verification quality.  
2. **Audits** — QRL Halborn/ToB work; QAN Hacken audits; Algorand long production history. Q-VITRN: no published third-party audit.  
3. **Capital & ops** — Algorand Foundation holdings, QAN ~$15M+, Abelian ~$3M, Cellframe $900k, EF-scale research budgets. Q-VITRN funding: unknown.  
4. **Protocol integration** — Native account types (Algorand Falcon-1024) beat an app desk for chain-wide safety.

## Where Q-VITRN is comparatively strong (still testnet)

1. **Operable research desk** with mirror-linked receipts (not slides-only).  
2. **Additive mode surface:** ML-DSA-65 + Falcon hybrids + SP1 STARK + Ajtai accumulator + ML-KEM custody + threshold demos + royalty/bridge fraud prototypes on one topic.  
3. **Honest labeling** (`signerType`, `provesHardware=false`, `qrng=false`, no TVL claims).  
4. **Hedera-native** evidence trail useful to Hedera’s own 2027 PQ key-type work.

## Funded next-step plan (Q-VITRN — for outreach)

If funded, the stated build order is: **mainnet deployment** → **independent audits** → **FIPS 206 Falcon** when the standard lands → **SP1 compressed proofs** → **ZK lattice accumulator** → **threshold ML-DSA in production** (beyond desk multi-sig). Until then, everything above remains testnet research.

---

## Mirror sequences to cite (examples from this build window)

| Seq | What |
| --- | --- |
| 122 | SP1 core STARK path |
| 117–120 / 123 | Falcon hybrid stamps |
| 121 | Ajtai/SIS accumulator |
| 125–128 | Royalty-gate + bridge-fraud (fresh wallet D) |
| 129–132 | Same flows (used wallet A) |
| 137–140 | Later royalty/bridge re-runs during screenshot capture |

Always re-check https://hashscan.io/testnet/topic/0.0.11345042 before citing a seq in outreach.
