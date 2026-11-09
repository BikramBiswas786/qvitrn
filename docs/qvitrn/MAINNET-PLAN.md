# Mainnet plan for q-vitrn/seal@1 (document only)

Nothing in this file is deployed. Everything on the live site is Hedera testnet. Written 2026-11-09. No mainnet topic, account or funding page exists; none is created by this plan.

## What ships

One object: the full-file batch seal (`SEAL-SPEC.md`) and its mirror-only verifier (`tools/verify.mjs`). The 24 desk services
stay on testnet as demos. No new token is created for mainnet.

## Before mainnet

1. Publish `SEAL-SPEC.md`, the test vectors and `verify.mjs` with a version tag and a checksum, so a reader can check a seal
   with no Q-VITRN host at all.
2. Get an outside review of the spec and the verifier.
3. Re-run every vector against the mainnet topics once they exist (new vector seals, same expected results).

## Topics

- A new mainnet main topic and a new mainnet material topic.
- **No admin key** on either topic, so no one, including us, can delete them or change their keys.
- Submit key on the material topic: the 2-of-3 fee account's key list (below), so only paid seals write witness frames. The
  main topic may stay open; a commitment only counts if its witness and announced key check out.
- Auto-renew account: the fee account, funded for several years of topic renewals.

## Who pays, and how

- The user pays **HBAR from their own Hedera account**, per batch. No QVUSD, no prepaid credit, no new token.
- Two ways, both with the user's own key signing:
  - the user's wallet submits the witness frames and the commitment itself (they pay the network fee directly), or
  - the user sends one HBAR transfer to the fee account with the batch root in the memo, and the desk writes the frames. A seal
    is written only after the mirror shows that transfer.
- The price is the network cost plus a small, published service fee. Hedera publishes $0.0008 per ConsensusSubmitMessage plus
  $0.00000068 per byte (https://docs.hedera.com/networks/fees). Our own arithmetic from those two numbers, not a published fee,
  puts a 1,000-file batch at about $0.090 or less in network fees (SEAL-SPEC, Cost).
- On testnet the same batch costs 1 QVUSD of test credit, checked before any charge and refunded once if the seal refuses.

## Fee account: 2-of-3

- A Hedera account whose key is a threshold key list, 2 of 3.
- One key held by the founder. The other two by two different people outside the company, on separate hardware.
- Any spend, key change or topic setting needs two signatures (Hedera scheduled transactions collect them).
- The fee account only takes and pays fees. It does not verify ML-DSA. No contract verifies ML-DSA: the signature does not
  fit a Hedera transaction (public key plus signature is 5,261 bytes against a 6 KB transaction limit), and the proof stays
  on the topic.

## Account keys

User and fee-account keys stay ECDSA or Ed25519 until Hedera ships a post-quantum account key type. The page and the spec
say so (SEAL-SPEC, Boundary). The seal is post-quantum; the paying account is not.

## Not in scope

- No new token, no raise on QVUSD.
- No on-chain ML-DSA verifier, no ZK proof of an ML-DSA signature.
- No account-key migration layer (that is Hedera's roadmap, on FN-DSA).

## Launch checklist

- [ ] Spec v1 tagged, vectors and verify.mjs published with checksums
- [ ] Outside review done, findings fixed
- [ ] Mainnet topics created without admin keys; IDs published in the spec
- [ ] 2-of-3 fee account created; three holders confirmed; a test spend signed by two of them
- [ ] HBAR payment path live; QVUSD path disabled on mainnet
- [ ] Mainnet vectors sealed and verified with the site turned off
