# Mainnet plan — document only

Nothing in this file is deployed. The live desk (https://qvitrn.vercel.app) is Hedera **testnet**. There is no mainnet topic, no mainnet account, no mainnet token, and no mainnet fee address. This plan does not create them. Written 11 November 2026. It replaces the 9 November note, which covered only the batch seal.

## What would ship, and what would not

Four products exist on testnet. A mainnet cut is smaller than the desk.

| Product | On mainnet, if it ever ships | Stays off mainnet |
|---|---|---|
| Q-Vault | The `.qvault` format and the standalone opener. An optional ciphertext file only if the user pays their own HBAR. | The key, the plaintext, and any homomorphic evaluation key |
| Lattice stamp and integrity receipt | `q-vitrn/seal@1` as specified in `SEAL-SPEC.md`, checked by `tools/verify.mjs` against the mirror only | Test credit, QVUSD |
| Threshold and multi-party | Not in the first cut. The pages stay testnet demos until an outside review of the threshold code exists | Custody packs of live client assets |
| AI job receipts | Not in the first cut | STARK modes, and any Groth16 or PLONK wrap |

No new token is created. QVUSD (`0.0.11345194`) is a testnet token. It does not move to mainnet. There is no dollar invoice in this plan.

## Before any mainnet identifier exists

1. Tag `SEAL-SPEC.md`, the seal vectors, `tools/verify.mjs`, and `public/tools/open-vault.mjs` with the checksums already written beside them.
2. An outside reviewer reads the spec, `verify.mjs`, `src/lib/qvitrn/vault-core.mjs`, and `src/lib/qvitrn/vault-pay.mjs`, and the findings are fixed. `docs/qvitrn/AUDIT-PASS-1.md` is the author's first pass. It is not that review.
3. A 2-of-3 fee account exists, with the three keys held by three people on separate devices. A test spend has been signed by two of them. Those people are not appointed by this document.
4. The user pays **HBAR from their own account**. There is no faucet on mainnet, no prepaid credit, and no "set up sends 0.5 HBAR."

Until those four are true, do not create a topic.

## Topics, if they are created later

- One main topic and one material topic, both **without an admin key**, so nobody, including the operator, can delete them or change their keys.
- Submit key on the material topic: the 2-of-3 fee account, so only a paid seal writes witness frames.
- The main topic may stay open. A commitment counts only when its witness and announced key check out.
- Auto-renew account: the fee account, funded for several years of renewals.
- Do not reuse the testnet ids `0.0.11345042`, `0.0.11384804`, or `0.0.11381220`.

## Who pays

The user pays the network fee plus a service fee that is published in HBAR before the first mainnet seal. Two paths, both signed by the user's own key:

- The user's wallet submits the witness frames and the commitment. They pay the network directly.
- Or the user sends one HBAR transfer to the fee account with the batch root in the memo, and the desk writes the frames only after the mirror shows that transfer. A retry looks up the same transfer. It does not take a second fee.

Hedera publishes its own fee schedule at https://docs.hedera.com/networks/fees. Those are network fees, not a Q-VITRN price. A worked example in `SEAL-SPEC.md` is an estimate, not an invoice.

## Q-Vault on mainnet

- Seal and open stay in the user's process. The standalone opener does not call the website.
- A chain copy, if offered, is ciphertext. The file key is cleared after the write. The topic note holds hashes.
- The optional public statement (`q-vitrn/vault-predicate@1`) stores hashes. It does not store a signature that does not fit in 1,024 bytes, and it does not store a key. It is not homomorphic encryption and not a zero-knowledge proof.
- `hybridAesKey` in vault@2 is domain-separated SHA-256 of the two shared secrets. It is not NIST SP 800-56C HKDF. A mainnet package does not silently change that function. A different KDF is a new package version.

## Account keys

User keys and the fee-account key stay ECDSA or Ed25519 until Hedera ships a post-quantum account key type. A cryptographically relevant quantum computer can forge those account keys. It does not, by that alone, open a vault whose key was never uploaded. The next seal performed on a hostile website can still be stolen, because the JavaScript sees the key.

## Testnet starter balance (not a mainnet action)

Set up on testnet sends **0.5 HBAR** from PQFaucet2 `0.0.11383404`. The ciphertext copy costs **1 HBAR** plus a network fee, so the button stays off under about 1.2 HBAR. Raising the starter gift is `setAmounts` on that contract. The code ceiling is 2 HBAR. The call needs **2 of 3 guardians**. This plan does not send that call. A one-time transfer from the operator was not added. A mainnet user brings their own HBAR. There is no starter gift to raise.

## Not in this plan

- No mainnet deployment, topic, or account.
- No faucet, no QVUSD, no fiat collection, no Stripe.
- No on-chain ML-DSA verifier. The signature does not fit a Hedera transaction as a contract argument in one shot, and the proof stays with the user or in chunked topic messages.
- No claim that the system is the best post-quantum project, or that a government with a quantum computer can do nothing.

## Checklist

- [ ] Spec, vectors, `verify.mjs`, and `open-vault.mjs` tagged, checksums published
- [ ] Outside review of the spec, the verifier, `vault-core.mjs`, and `vault-pay.mjs`, findings fixed
- [ ] Mainnet topics created with no admin key; ids written into the spec after they exist
- [ ] 2-of-3 fee account created; three holders; a test spend signed by two of them
- [ ] Price published in HBAR; QVUSD path absent
- [ ] Mainnet vectors sealed and verified with the website turned off
- [ ] Vault chain copy, if offered, shows file id, payment id, and anchor, and a retry does not charge twice

None of these boxes are checked.
