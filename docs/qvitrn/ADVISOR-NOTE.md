# Advisor note — 11 November 2026

This is a static note for the founder and for anyone advising the company. It is not a pitch. It is what the desk is, what it is not, and the order of work from here. The live site is https://qvitrn.vercel.app. Network: Hedera testnet. Nothing in `MAINNET-PLAN.md` has been deployed.

## What you can say

- A file can be sealed in the browser as a `.qvault`: AES-256-GCM, wrapped by ML-KEM-768 and X25519 together, signed by ML-DSA-65 and SLH-DSA. The key is not uploaded. A local opener (`/tools/open-vault.mjs`) opens it with no server.
- A hash can be stamped on a public Hedera testnet topic. Anyone can check it from the mirror, including with `/tools/verify.mjs` and the website turned off.
- Optional chain copy of a vault is ciphertext. The file key is cleared. The topic note is hashes. One payment stores one file. A retry does not take a second HBAR.
- Prices on the product page are 0, 1 QVUSD of test credit, or 1 testnet HBAR. No dollars are collected.

## What you must not say

- Not "the best post-quantum project." QRL has been on mainnet since 2018. Algorand has Falcon accounts. This desk is a browser file seal plus testnet receipts.
- Not "a government with a quantum computer cannot break it." A cryptographically relevant quantum computer forges the classical Hedera account. It does not, by itself, open a vault whose key was never uploaded. The next seal on a replaced website can still be stolen.
- Not "audited." `AUDIT-PASS-1.md` and `AUDIT-PASS-2.md` are the author's readings. No outside reviewer has signed.
- Not "2-of-3 custody" for the Quick run on `/tthreshold`. That run holds every share in one browser tab. Escrow is k independent signatures, which is a different thing. See pass 2.
- Not "mainnet," "invoice," or "pilot of live client files." Testnet. Dummy files. A pilot of hash receipts on non-sensitive copies, with this note in the room, is the largest honest step.

## What is already true, so do not rebuild it

| Item | State |
|---|---|
| Four products, modules inside them | Live |
| Hash-only predicate on the topic | Live, sequence 949 and 978 |
| Store button off under ~1.2 HBAR | Live. Faucet still 0.5 HBAR |
| Payment matcher follows the HBAR transfer list | Live since `5261429` |
| Standalone opener and verifier, with checksums | Live |
| Mainnet plan | Document only |

## Ordered work for you (the founder)

1. **Commission the outside review.** Scope: `vault-core.mjs`, `vault-pay.mjs`, `SEAL-SPEC.md`, `verify.mjs`. Ask the reviewer to say whether the threshold WASM is in scope. Budget a fixed review, not a bounty. Do not start mainnet before the findings are fixed. This is the item that unlocks everything else a buyer will ask for.
2. **Decide the faucet, in writing.** Either leave the store button off for a fresh wallet (current, honest), or have two of the three guardians call `setAmounts` on PQFaucet2 `0.0.11383404`. Ceiling is 2 HBAR. Do not ask the operator to silently top wallets up.
3. **Sign the opener.** Publish a signature over `open-vault.sha384` from a key you control and name. A checksum without a signature still means "trust this download."
4. **Do not create a mainnet topic** until the checklist in `MAINNET-PLAN.md` is actually checked. The first cut, if it ever ships, is the seal plus the opener. Not the 24 desks. Not QVUSD.
5. **Do not take a corporate pilot of live client files.** Hash receipts on copies of non-sensitive documents, on testnet, with this note attached, is the ceiling.

## Build plan (desk engineering, in order)

Do these one at a time. Run the live end-to-end suite after each one that changes a page or an API. Do not batch them into a rewrite.

1. **Predicate re-check tool.** Input: a topic sequence, the ML-DSA signature, the SLH-DSA signature, and the public keys (all already in the `.qvault`). Check that the topic hashes match, then verify both signatures. Today a reader of the topic alone cannot do this. This is the highest-value missing piece, because it makes the optional on-chain statement checkable without the website.
2. **Separate-device threshold demo, or stop calling the one-tab run a ceremony.** The page now says the Quick run holds every share in one tab. A real demo is three browsers, three share files, one signature. Until that exists, keep the academic-PoC label.
3. **vault@3 only if a reviewer asks for HKDF.** `hybridAesKey` stays. A new KDF is a new package version, with a migration note, never a silent edit.
4. **Do not build:** homomorphic evaluation on the topic, a classical SNARK dressed up as post-quantum, Stripe, a dollar invoice, a mainnet deploy, a faucet raise from this desk.

## What a buyer diligence call should hear

Without the vault key, the ciphertext does not open, even if the host and the ledger are fully read. The paying account is still classical. There is no independent audit. This is testnet. It is not cleared for mass onboarding of real confidential documents.
