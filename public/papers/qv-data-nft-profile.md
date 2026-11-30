# Q-VITRN data-NFT profile

This is an application contract on Midnight Preview. It is not an assigned Midnight Improvement Proposal number. Midnight has not accepted it as a protocol standard.

It uses the token operations Midnight already ships: `mintUnshieldedToken`, `mintShieldedToken`, `receiveUnshielded`, and `sendUnshielded`.

What can be said after a real deploy and a signed call:

- Mode 2 mints one unshielded unit to the caller's Preview address. Lace can list that color. The color is not the file.
- Mode 3 mints one shielded unit to a shielded coin public key. Lace can show a shielded pill. The phrase is not in the coin.
- `buy` requires the listed price, 1, 2, or 3 tNIGHT, as `price * 1000000` STAR of `nativeToken()`, paid into the contract. `claim` sends that amount to the seller address stored when the item was listed.
- Hybrid mode can record a data-cell id. The cell holds PQ ciphertext. Node operators see ciphertext. They do not see the plaintext or the 32-word phrase.

What is not true until those calls exist on Preview:

- There is no contract address in this repository.
- A commitment hold is not a wallet-visible token.
- The plaintext file is not on the ledger.
