# Midnight Preview onboarding · Q-VITRN

## Proof server (team path)

Vercel cannot run Docker. Do not move the site to Railway to fix that. Three paths, and they are not the same:

| Who | Proving | Witness |
| --- | --- | --- |
| 1AM user | Wallet `getProvingProvider` (WASM in the wallet) | Stays in the wallet. No Docker. |
| Lace user | `http://localhost:6300` only | That person's machine. Lace has no other setting. |
| Deploy job | GitHub Actions service `midnightntwrk/proof-server:9.0.2` on `127.0.0.1:6300` | No user witness. Manual workflow only. |

A remote proof server is refused. It sees private inputs. Use 9.0.2, not 9.0.1.

Local Lace command:

```bash
docker run -p 6300:6300 -e MIDNIGHT_PROOF_SERVER_VERBOSE=true midnightntwrk/proof-server:9.0.2
```

The deploy check is **Actions → Midnight proof server 9.0.2 → Run workflow**. It curls `/version` and stops. It does not call `commit(digest)` and it does not replace cell `6847a6bf…0e17`.

Membership stays labelled **rehearsal, not on-chain** until a contract from `member-allowlist.compact` is deployed from that loopback job. A green check does not submit a circuit by itself.

Person 1 uses Midnight Preview (ledger 9) with native tNIGHT + DUST. This guide is only for Person 1.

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

The indexed contract state of the legacy cell contains the sentence digest above. It does not contain the verifier key produced by the current 0.36.1 build. A later cell, `5a43a086757f481bbc84e1a3b7727ca8156ce3f660c777ccdc2a0559e112d0ac`, was deployed from this source. Do not delete the legacy cell.

Anyone can check the published sources without asking us:

```bash
node scripts/verify-build.mjs
printf 'qvitrn/midnight-epoch-commit@1\nThe public SHA-256 of this sentence is the contract state.' | sha256sum
```

Expected sentence digest: `6703ccf7091af2fe3a09b8b7e27811ba14edc8b17e930571f685e7654fe66a2b`.

The indexer query for the live cell is `contract(address: $a) { address state }` on `https://indexer.preview.midnight.network/api/v4/graphql`. A verifier-key hash in `compact-build.json` proves the build matches the record. It does not prove the legacy cell was built from that record.

The current check is `bindHash` in [bind-hash.compact](/papers/bind-hash.compact). It recomputes SHA-256 of three exact 32-byte fields: the domain `qvitrn/midnight-bind@1` padded with zeros, the file hash, and the statement. It does not verify ML-DSA or SLH-DSA. The application does that first. Cell `7cd89f0a37bd8e6b336317079a0803f7f2b8bbd3a3b5f18f78526bed82cf8a3a` stores binding `94d1653bbd335f4dd8d94d62c31a37c5b10561002ada8fc643dd88189761bbdb`. Call [e8e9d54e…2566](https://midnight-preview.subscan.io/extrinsic/0xe8e9d54ef27abe2dcdd52b5ac8b364d5b9d2c4bb691ad7166a51ada6fbaa2566), block 221107. Network: Midnight Preview.

`commit(digest)` is historical. It stored caller-supplied bytes and did not recompute this binding.

## What a developer commits

The sentence digest is a deployment check on the legacy cell. The value on cell `5a43a086757f481bbc84e1a3b7727ca8156ce3f660c777ccdc2a0559e112d0ac` is SHA-256 of the whole public seal file.

The preimage is the exact UTF-8 of `/papers/midnight-epoch-statement-seal.json`: `JSON.stringify` of the public seal, no extra space, no trailing newline. That file is the whole seal JSON. It includes the statement field, both public keys, both signatures, the KEM public key and ciphertext, and the hash chain. The statement field is a different hash. The circuit does not parse the JSON and does not check ML-DSA. The source is `/papers/epoch-commit.compact`.

```bash
sha256sum public/papers/midnight-epoch-statement-seal.json
```

That digest is `a55dc93cc086e9134ac269450f6a17952f9b6c7f5d49e0768df483af504e8d31`. The statement field inside the file is `08d9cf7b7a5cf5904d1c73face564427127f16adc0425cab357b8ba4008f7ef7`. They are not the same.

Five separations, and they are not the same object:

| Layer | What it is |
| --- | --- |
| Browser signs | The message, with fresh ML-DSA-65 and SLH-DSA-SHA2-128s. The KEM secret stays in the tab. |
| Application verifies | Recompute the statement field. Both signatures and the SHA-256 chain must hold. |
| Compact commits | `commit(digest)` stores SHA-256 of the whole public seal file. |
| Wallet authorizes | One unshielded tNIGHT self-transfer. The wallet does not check the seal. |
| Preview ledger records | The commit call or the transfer. The seal JSON is not a field inside the extrinsic. |

The legacy cell still holds the sentence digest. The later cell holds the file hash. Do not treat a tNIGHT transfer as proof of the signatures.

Five preview wallets each cut a fresh epoch and authorized one self-transfer of 1,000,000 raw tNIGHT. Those transfers did not call `commit`. The record is `/papers/midnight-user-bindings.json`.

