# Fixing the six partial stages

Stage 1 is the only one changed in this pass. It is still partial. A paid stamp can no longer mint QVUSD unless the payee's own ECDSA key signs the exact mint. The operator key is still an environment variable.

## Stage 1 — Gateway

What already ran: the allowlist, the hourly cap, and the ML-DSA-65 check on the document. Sequence 15 is that record. The ML-DSA key is generated in the browser. It is not the Hedera account key, so it never authorized the mint.

What changed: `submitJob` refuses a paid job before it writes to the topic when `payerSignatureHex` is missing or does not recover to the compressed key on the mirror. The message is `q-vitrn/transfer@1`, the account, the gross micro-USD, and the nonce. The wallet signs it with `personal_sign`. The check uses the account key type `ECDSA_SECP256K1`. Operator `0.0.10015230` is that type. An ED25519 account is refused. A post-quantum key cannot be a Hedera account key.

What is still open:

1. The supply key remains with the operator. This route will not mint without the signature. A different route, or the operator at the Hedera portal, still can.
2. The operator private key is still an environment variable. A KMS signer is the next step, and it has to be an ECDSA secp256k1 signer. There is no KMS on this account, so none was added.
3. No paid stamp has been sent through the new gate yet. Until one receipt shows a signature that matches the payee, the stage stays partial.

How to try it: open `/stamp`, connect the payee with MetaMask, cut the lattice key, sign the hash, then press "Sign the mint" and stamp. If the mint signature is missing, the server returns "The payee has not signed the mint. Nothing was minted."

## The other five

| Stage | The one change that would make it live | Why it is not in this pass |
| --- | --- | --- |
| 6 Auction | An independent account locks margin, and a missed reveal moves that margin under a key the desk does not hold alone. | Both accounts in the existing fill are on this desk. `ledgerSubmit` stays false. |
| 7 Relay | The client signs from a wallet this desk cannot open. | The 2-of-3 keys were generated here. |
| 8 Sandbox | A circuit result the desk did not compute, with the local simulator shown beside it. | The Bell numbers are still the local simulator. No credential is minted for them. |
| 9 Escrow | The client and the worker sign the release from their own wallets. | Escrow `0.0.11354201` paid, and all three keys are on this desk. |
| 10 Fault | A second party submits a full SHA-384 leaf the operator signed and then omitted. The bond moves only if that proof fails. | Sequence 24 is 16 hex characters. Vault `0.0.11354662` still holds 10000 QVUSD. A contract cannot read the mirror by itself. |
