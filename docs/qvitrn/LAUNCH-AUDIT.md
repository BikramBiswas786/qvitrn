# Launch audit — 11 November 2026

This is a diligence note, not a brochure. It answers four questions that came up after a walk that loaded pages and never sent a transaction: where the chain transactions are, what stays closed if the host or the Hedera operators are hostile, what a quantum computer does and does not break, and whether this is ready for investors, public onboarding, or a corporate pilot.

Live desk: https://qvitrn.vercel.app
Network: Hedera **testnet** only. No mainnet deployment. QVUSD (`0.0.11345194`) is a test token.

## Why the previous walk had no transaction

A page load is not a blockchain transaction. The script `scripts/e2e/product-lines.mjs` was written to confirm prices and a local seal. Its header says it does not pay 1 HBAR and does not send a secret. That run produced screenshots and zero new consensus messages.

Two different things both get called “the vault”:

| Step | What moves | Chain transaction? |
|---|---|---|
| Cut keys, seal, download `.qvault`, open it again | AES-256-GCM ciphertext is built in the browser. The key file stays in the browser or in a download. | **No.** That is the point. A seal that needs the chain is not a seal if the chain is down. |
| Pay 1 HBAR and store | The wallet sends 1 HBAR to operator `0.0.10015230`. The desk writes **ciphertext** to a Hedera file, removes the file key, and posts a hash note on topic `0.0.11345042`. | **Yes.** File create, file append, key delete, and a topic message. |

The chain copy from 10 Nov is file [0.0.11396236](https://hashscan.io/testnet/file/0.0.11396236), payment [0.0.11396212@1794318978.049200396](https://hashscan.io/testnet/transaction/0.0.11396212@1794318978.049200396), topic sequence 899. A community tester later paid 1 HBAR and the desk did not write the file, because the mirror listed the JSON-RPC relay as the sender. That matcher was fixed (commit `5261429`) to follow the HBAR transfer list. The tester’s HBAR was not recovered here: this environment does not hold that wallet’s key, and a second payment was not sent.

Set up still sends **0.5 HBAR**. The chain copy costs **1 HBAR** plus a network fee. A wallet that only has the starter balance cannot complete “Pay 1 HBAR and store.” The `.qvault` does not need that payment.

Paid services other than the vault (stamp, batch, seal, escrow, threshold, job, auction, and the rest) write a PQSpendGate credit spend and a topic message. Those ids are what `scripts/e2e/product-tx.mjs` requires. A green page with no mirror row is a failure of that test. Check and Offer are reads. They are not missing transactions.

## What is actually protected

vault@2 (`src/lib/qvitrn/vault-core.mjs`):

- File encrypted with AES-256-GCM.
- The AES key is SHA-256 of a domain string, the ML-KEM-768 shared secret, and the X25519 shared secret (`hybridAesKey`). Breaking only the lattice wrap or only X25519 does not yield the file key.
- The package is signed by ML-DSA-65 (FIPS 204) and SLH-DSA-SHA2-128s (FIPS 205).
- `/api/vault` refuses the plaintext and every secret key.

### If Vercel is compromised, and the Hedera operators are compromised, and the chain itself is not

Split this by time.

**Already sealed, key only on the user’s machine.** Staff who can read the Vercel deployment, the operator account, the mirror, or the Hedera file see ciphertext, public keys, signatures, and hashes. They do not get the vault key from those systems, because it was never uploaded. A frozen file (key deleted) cannot be decrypted by whoever runs the file service. Finalized topic history is not rewritten by an application operator. This is the claim that is actually true.

**The next time someone opens the website.** A compromised host can ship different JavaScript. That script can read the key at the moment it is created or loaded. Host compromise is not safe for a *future* seal performed on that host. There is no hardware key, no signed release binary, and no reproducible-build attestation yet. Do not tell a buyer the website is safe against its own publisher.

**Operator key.** Whoever has `HEDERA_OPERATOR_KEY` can spend the operator’s testnet HBAR and submit messages as the operator. They still cannot open a vault whose key they do not have.

**Classical account.** The Hedera account that pays fees is ECDSA. Compromise of that key, or a future cryptographically relevant quantum computer, can move HBAR and QVUSD and can rewrite files that still have a file key. It does not open a frozen ciphertext whose vault key is elsewhere.

## What a government with a quantum computer can and cannot do

Do not say “a government with a quantum computer cannot break this.” That sentence is false as a blanket claim.

- Shor’s algorithm breaks RSA and ECDSA, including the Hedera account key, once a cryptographically relevant quantum computer exists. NIST standardized ML-KEM, ML-DSA, and SLH-DSA for that threat. ML-KEM-768 and ML-DSA-65 are Category 3 parameter sets. SLH-DSA-SHA2-128s is Category 1.
- AES-256-GCM is not a lattice scheme. Grover’s algorithm is a quadratic speedup. A 256-bit key is still treated as out of reach. That is an estimate, not a proof.
- Lattice schemes do not have an unconditional proof that no future algorithm breaks them. Hybrid wrapping means an attacker must break both ML-KEM-768 and X25519 to recover this file key. It does not mean the file is safe against every future paper.
- None of this matters if the key is phished, malware reads `vault-keys.json`, the browser is hostile, or the implementation is wrong. There has been no independent cryptographic audit of this repository.

The sentence that is fair to put on the site:

> Without the vault key, the ciphertext does not open. The host and the ledger can be read in full and they still do not have that key. The paying account is still classical. This is not a proof against every future attack, and it is not a claim that a party who has the key can do nothing.

## Is it the best project?

No. Several projects are ahead on the axes that matter for a public chain.

| | Ahead of this desk | This desk is ahead on |
|---|---|---|
| QRL | Mainnet since 2018, wallets, years of operation | No browser full-file hybrid vault of this shape |
| Algorand | Falcon state proofs and Falcon accounts on mainnet | Not a document-seal product |
| Ethereum | Research depth, funding, client diversity | No end-user PQ file seal on mainnet today |
| Hedera protocol | The network this desk sits on | No PQ account key type yet |

The distinctive piece is narrow and real: a browser-local hybrid seal whose ciphertext is a self-contained `.qvault`, plus testnet receipts around it. It is not the first post-quantum project, not a new L1, and not a replacement for Hedera consensus. The longer matrix is `docs/qvitrn/COMPARISON.md` (8 November 2026).

## Ready for what?

| Use | Verdict | Why |
|---|---|---|
| Investor technical diligence | Yes, with this note in the room | The cryptography is specific and the limits are written down. |
| Public testnet trial on dummy files | Yes | Set up, stamp, seal, and verify are built for a new wallet. |
| Mass onboarding of real confidential documents | **No** | Testnet, no third-party audit, host can be swapped, starter balance cannot pay the chain copy, no support desk, no insurance. |
| Corporate pilot of live client files or client assets | **No** | A pilot of hash receipts on copies of non-sensitive documents, on testnet, with this threat model, is the largest honest step. |
| “Even if the chain team and the host are hostile, old ciphertext stays closed” | Yes, for files already sealed, key offline | Not for the next seal performed on a hostile site. |
| “A quantum computer cannot break it” | **No** | See above. |

## What still has to be true before a public launch

These apply to the vault and to the other product lines. Closing one box on the vault does not make stamp, custody, or job receipts a public product.

1. A wallet that has just been set up must be able to complete one chain copy, or the button must stay off with the reason (0.5 HBAR in, about 1.2 HBAR required). The button stays off under 1.2 HBAR and says the faucet was not raised. Raising it is a 2-of-3 `setAmounts` on PQFaucet2, ceiling 2 HBAR. That call was not sent.
2. Every successful chain copy shows the file id, the payment hash, and the anchor transaction, and the page can download `q-vitrn/vault-receipt@1`. A retry must not take a second HBAR. That matcher is in `vault-pay.mjs` and was exercised on 11 Nov (file `0.0.11409903`). The receipt says it is not a tax document.
3. An independent review of `vault-core.mjs` and the payment matcher, published with the report. The author's first pass of all four lines is `AUDIT-PASS-1.md` (also `/guide/AUDIT-PASS-1.md`). The vault-only reading is `AUTHOR-REVIEW.md`. **Neither is an independent audit. The product is not audited.**
4. A way to seal and open without trusting the website that served the JavaScript. `public/tools/open-vault.mjs` is generated from `vault-core.mjs`. `open-vault.sha384` is the checksum. You still trust the file you run. There is no signed binary. This gate is not fully closed.
5. Fiat invoicing, if a price is going to be stated in dollars. The product page, `/services`, `/path`, and the stamp sentence on `/books` no longer state a dollar charge. What moves is testnet HBAR and testnet QVUSD. No dollars are collected.
6. Mainnet is `MAINNET-PLAN.md` (also `/guide/MAINNET-PLAN.md`). It is a document only. Nothing in it was deployed.

## Four products, then modules

Not twenty-four businesses.

| Product | What the buyer does | What is on chain |
|---|---|---|
| Q-Vault | Seal, save `.qvault`, optional 1 HBAR ciphertext copy, open with the same key | Ciphertext file and a hash note, or nothing if they skip the copy |
| Lattice stamp and integrity receipt | Stamp or batch the hash, then seal the file on the same page | Hash, signature commitment, not the file |
| Threshold and multi-party | Approval or release stays on its page; the deal file is sealed beside it | Lattice approval and a credit spend |
| AI job receipts | The receipt is the hash; the output file is sealed beside it | Receipt, not the output, unless they also store a ciphertext |

Witness, attest, auction, royalty, bridge fraud, fault, consume, offer, and cage stay modules inside those lines.

## Optional public statement (not FHE, not a SNARK)

After a seal, the vault page can anchor `q-vitrn/vault-predicate@1`. The browser signs a label plus the package hash and the plaintext hash with ML-DSA-65 and SLH-DSA. The topic stores those hashes and hashes of the signatures. It does not store the key, the plaintext, the ciphertext, or a homomorphic evaluation key. A classical SNARK was not added: it would not be post-quantum. A reader of the topic alone cannot re-verify the lattice signature; they need the signature bytes, which stay in the `.qvault`. Detail is in the author review.

Specialized pages are modules. They are not a fifth business.

## Live run, 11 November 2026

Account [0.0.11409800](https://hashscan.io/testnet/account/0.0.11409800). One fresh wallet. Each line was clicked on the live site. A step counted only if the mirror returned the transaction. Check and Offer are reads: they are supposed to write nothing.

| Line | What was confirmed |
|---|---|
| Set up | [0.0.10015230@1794395906.216030762](https://hashscan.io/testnet/transaction/0.0.10015230@1794395906.216030762), [0.0.10015230@1794395909.364723133](https://hashscan.io/testnet/transaction/0.0.10015230@1794395909.364723133), side topic [#116](https://hashscan.io/testnet/topic/0.0.11384090/message/116) |
| Integrity | Stamp main [#901](https://hashscan.io/testnet/topic/0.0.11345042/message/901). Batch [#902](https://hashscan.io/testnet/topic/0.0.11345042/message/902). Seal [#903](https://hashscan.io/testnet/topic/0.0.11345042/message/903), verify from the mirror **PASS**. Check scanned the topic and wrote nothing. |
| Custody | Pack custody topic [#32](https://hashscan.io/testnet/topic/0.0.11361992/message/32) and main [#904](https://hashscan.io/testnet/topic/0.0.11345042/message/904). Escrow [#905](https://hashscan.io/testnet/topic/0.0.11345042/message/905). Threshold escrow [#906](https://hashscan.io/testnet/topic/0.0.11345042/message/906). T-threshold [#907](https://hashscan.io/testnet/topic/0.0.11345042/message/907). Guard [#908](https://hashscan.io/testnet/topic/0.0.11345042/message/908). Migrate [#909](https://hashscan.io/testnet/topic/0.0.11345042/message/909). |
| Attest | Header attestation [#910](https://hashscan.io/testnet/topic/0.0.11345042/message/910). Bridge claim [#911](https://hashscan.io/testnet/topic/0.0.11345042/message/911) and [#912](https://hashscan.io/testnet/topic/0.0.11345042/message/912). Relay wallet transfer [0x29308c2e…](https://hashscan.io/testnet/transaction/0x29308c2ee8fc7786e4460406e8079d997296a22fb027d9b6fa9ad03ce0b2dbdf). |
| Jobs | Job receipt [#913](https://hashscan.io/testnet/topic/0.0.11345042/message/913). Job batch [#914](https://hashscan.io/testnet/topic/0.0.11345042/message/914). |
| Economic | Auction [#915](https://hashscan.io/testnet/topic/0.0.11345042/message/915) and [#916](https://hashscan.io/testnet/topic/0.0.11345042/message/916). Ladder [#917](https://hashscan.io/testnet/topic/0.0.11345042/message/917). Royalty [#918](https://hashscan.io/testnet/topic/0.0.11345042/message/918) and [#919](https://hashscan.io/testnet/topic/0.0.11345042/message/919). Offer quoted and wrote nothing. |
| Q-Vault | Local seal is not a transaction (32,210-byte package, price 0). Chain copy is. |

Q-Vault chain copy, same account, after a 0.6 HBAR and a 0.3 HBAR top-up. The starter 0.5 HBAR cannot pay this. A first attempt at 1.05 HBAR failed in the wallet with “insufficient funds for intrinsic transaction cost” and did not move the 1 HBAR. At 1.35 HBAR it went through:

- Payment [0.0.7314364@1794396411.429047712](https://hashscan.io/testnet/transaction/0.0.7314364@1794396411.429047712) (Ethereum transaction; the mirror sender is the relay). Transfers: account 0.0.11409800 paid 1.02709 HBAR, operator 0.0.10015230 received 1.00000 HBAR. Hash `0x8153e38e59fe0ee19c55a37b1ad0159203d081884b8b21d0f95cf7273ab775bd`.
- File create [0.0.10015230@1794396414.266814310](https://hashscan.io/testnet/transaction/0.0.10015230@1794396414.266814310) → file [0.0.11409903](https://hashscan.io/testnet/file/0.0.11409903)
- Seven file appends, then key clear [0.0.10015230@1794396425.330396204](https://hashscan.io/testnet/transaction/0.0.10015230@1794396425.330396204)
- Topic note [#920](https://hashscan.io/testnet/topic/0.0.11345042/message/920): `frozen: true`, plaintext size 53, plaintext SHA-384 only. The note does not contain the sentence.

The mirror’s `/files/{id}` REST path returns 404 for this file and for the earlier file 0.0.11396236. The file id is the `entity_id` on the file-create transaction. That 404 is not evidence the file was not created.

First harness failure this session: the headless wallet did not answer `wallet_requestPermissions`, so Connect never finished and no transaction was sent. That was the test, not the desk. After the mock answered the permission, the run above is what the mirror shows.
