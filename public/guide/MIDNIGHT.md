# Midnight Preview onboarding · Q-VITRN

## Local proof server (do this first)

Vercel cannot run Docker. The proof server runs on your machine. Do not send real private witnesses to a shared server.

1. Install Docker and start it.
2. Start proof server 9.0.2. Confirm this image against the current Midnight docs if the name changes:

```bash
docker run -p 6300:6300 -e MIDNIGHT_PROOF_SERVER_VERBOSE=true midnightntwrk/proof-server:9.0.2
```

3. Check it is up: open http://localhost:6300 . The desk pings this URL and shows a green or red indicator.
4. Leave the desk setting at `http://localhost:6300`. It is stored in this browser only (`localStorage`, key `qvitrn.proofServerUrl`).
5. If you point it at any other host, the desk warns: Remote proof server. It will see your private inputs. Use demo data only.
6. A site served over HTTPS may block plain `http://localhost` in some browsers. If the indicator stays red, serve the desk from a local checkout.

Membership stays labelled **rehearsal, not on-chain** until that server is up and a contract from `member-allowlist.compact` is deployed. A green check does not submit a circuit by itself.

Midnight Preview (ledger 9) is the only seat that uses native tNIGHT + DUST. Other chains on this desk do not. This guide is only for Person 1.

## Five separations developers can use today

The desk gives a concrete pattern. The objects are different on purpose.

| What | Who does it | Object |
| --- | --- | --- |
| Browser signs | This tab | Fresh ML-DSA-65 and SLH-DSA-SHA2-128s over the message. KEM secret never leaves the tab. |
| Application verifies | Q-VITRN or your code | Recompute the 32-byte statement from domain + length-prefixed message, keys, signatures, KEM public key and ciphertext. Reject on mismatch. |
| Compact commits | `commit(digest)` (when proof server is up) | Exactly those 32 bytes. Not the JSON, not the signatures. |
| Wallet authorizes | Lace, 1AM, or the desk SDK path | One unshielded tNIGHT self-transfer. The wallet does not see the secrets and does not check the seal. |
| Preview ledger records | Indexer | The transfer. The statement is not a field inside the extrinsic. The public binding is the downloaded seal + the tx hash. |

Use the same split for:

- File integrity: message is the file hash or a short statement about it.
- AI-agent approval: message is prompt + model id + output hash.
- Research receipts: message is the claim or dataset statement.
- Recovery workflows: message is the recovery authorization statement.
- Privacy applications: only the statement goes to Compact; witnesses stay local.

Download the public seal and the five-layer pattern JSON from the product page. Both are free of secrets.


## What the contract stores (developer question)

The Preview commitment contract (`6847a6bf312f1eb46d07f0bc8277b3426949390170b0efa2d2bc1913fa9a0e17`) is a **legacy build, source match unproven**. It stores **one 32-byte SHA-256 digest**.

It does **not** store a seal JSON.  
It does **not** store the full epoch statement.  
It stores the SHA-256 of this exact sentence (UTF-8, including the single newline, no trailing newline):

```
qvitrn/midnight-epoch-commit@1
The public SHA-256 of this sentence is the contract state.
```

That digest is `6703ccf7091af2fe3a09b8b7e27811ba14edc8b17e930571f685e7654fe66a2b`.

The circuit `commit(digest: Bytes<32>)` writes the 32 bytes the caller supplies. It does not re-hash a JSON. Compact `persistentHash` is SHA-256. This repository **did** recompile the public sources with Compact toolchain 0.36.1. The record is `/papers/compact-build.json`. Run `node scripts/verify-build.mjs` to reproduce it. That compile does not prove the legacy cell was built from these sources.

- `/papers/epoch-commit.compact` (language 0.28.0, toolchain 0.36.1)
- `/papers/member-allowlist.compact` (membership rehearsal)
- `/papers/compact-build.json` (this compile record)

The indexed contract state contains the sentence digest above. It does not contain the verifier key produced by the current 0.36.1 build. No replacement cell was deployed: proof server 9.0.2 needs Docker, and this deployment cannot run Docker. Earlier anchors remain readable against the legacy address. Do not delete it.

Anyone can check the published sources without asking us:

```bash
node scripts/verify-build.mjs
printf 'qvitrn/midnight-epoch-commit@1\nThe public SHA-256 of this sentence is the contract state.' | sha256sum
```

Expected sentence digest: `6703ccf7091af2fe3a09b8b7e27811ba14edc8b17e930571f685e7654fe66a2b`.

The indexer query for the live cell is `contract(address: $a) { address state }` on `https://indexer.preview.midnight.network/api/v4/graphql`. A verifier-key hash in `compact-build.json` proves the build matches the record. It does not prove the legacy cell was built from that record.

## What a developer commits

The sentence digest is a deployment check. A seal has its own hash. That hash is what `commit(digest)` should store next.

The preimage is the domain `qvitrn/midnight-epoch@1`, then the message, both public keys, both signatures, and the KEM public key and ciphertext. Each of those is prefixed with its length. The downloaded JSON file is not the preimage.

Five separations, and they are not the same object:

| Layer | What it is |
| --- | --- |
| Browser signs | The message, with fresh ML-DSA-65 and SLH-DSA-SHA2-128s. The KEM secret stays in the tab. |
| Application verifies | Recompute the statement. Both signatures and the SHA-256 chain must hold. |
| Compact commits | `commit(digest)` stores that 32-byte statement and nothing else. |
| Wallet authorizes | One unshielded tNIGHT self-transfer. The wallet does not check the seal. |
| Preview ledger records | The transfer. The statement is not a field inside the extrinsic. |

The legacy cell still holds the sentence digest. Writing the statement into a Compact cell needs proof server 9.0.2. Until then, the public binding is the downloaded seal plus the indexed transfer. Do not treat the transfer as proof of the signatures.

Five preview wallets each cut a fresh epoch and authorized one self-transfer of 1,000,000 raw tNIGHT. `commit(digest)` was not called. The record is `/papers/midnight-user-bindings.json`.

