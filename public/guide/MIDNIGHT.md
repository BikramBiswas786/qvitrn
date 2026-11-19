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