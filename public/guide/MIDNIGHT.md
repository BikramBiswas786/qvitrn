# Midnight Preview onboarding · Q-VITRN

Midnight Preview (ledger 9) is the only seat that uses native tNIGHT + DUST. Other chains on this desk do not. This guide is only for Person 1.

## What the contract stores (developer question)

The Preview commitment contract (`6847a6bf312f1eb46d07f0bc8277b3426949390170b0efa2d2bc1913fa9a0e17`) stores **one 32-byte SHA-256 digest**.

It does **not** store a seal JSON.  
It does **not** store the full epoch statement.  
It stores the SHA-256 of this exact sentence (UTF-8, including the single newline):

```
qvitrn/midnight-epoch-commit@1
The public SHA-256 of this sentence is the contract state.
```

That digest is `6703ccf7091af2fe3a09b8b7e27811ba14edc8b17e930571f685e7654fe66a2b`.

The circuit `commit(digest: Bytes<32>)` writes the 32 bytes the caller supplies. It does not re-hash a JSON. Compact `persistentHash` is SHA-256. The source that produces this behaviour is public:

- `/papers/epoch-commit.compact` (language 0.28.0, toolchain 0.36.1)
- `/papers/member-allowlist.compact` (membership rehearsal)
- `/papers/compact-build.json` (this compile record)

The live cell `6847a6bf312f1eb46d07f0bc8277b3426949390170b0efa2d2bc1913fa9a0e17` is a **legacy build, source match unproven**.

The indexed contract state contains the sentence digest above. It does not contain the verifier key produced by the current 0.36.1 build. No replacement cell was deployed: proof server 9.0.2 needs Docker, and this deployment cannot run Docker. Earlier anchors remain readable against the legacy address. Do not delete it.

Anyone can check the published sources without asking us:

```bash
node scripts/verify-build.mjs
printf 'qvitrn/midnight-epoch-commit@1\nThe public SHA-256 of this sentence is the contract state.' | sha256sum
```

Expected sentence digest: `6703ccf7091af2fe3a09b8b7e27811ba14edc8b17e930571f685e7654fe66a2b`.

The indexer query for the live cell is `contract(address: $a) { address state }` on `https://indexer.preview.midnight.network/api/v4/graphql`. A verifier-key hash in `compact-build.json` proves the build matches the record. It does not prove the legacy cell was built from that record.

## Local proof server (default)

Vercel cannot run Docker. The proof server runs on your machine. Do not send real private witnesses to a shared server.

1. Install Docker.
2. Start proof server 9.0.2:

```bash
docker run -p 6300:6300 midnightntwrk/proof-server:9.0.2
```

3. Open http://localhost:6300 . The desk checks this URL and shows reachable or not.
4. Leave the desk setting at `http://localhost:6300`. It is stored in this browser only (`localStorage`, key `qvitrn.proofServerUrl`).
5. If you point it at any other host, the desk warns: remote proof server, it will see your private inputs, demo data only.
6. A site served over HTTPS may block `http://localhost` in some browsers. If the check stays red, use a local checkout of the desk.

Membership stays labelled **rehearsal, not on-chain** until that server is up and a contract from `member-allowlist.compact` is deployed. A green check does not submit a circuit by itself.

## Versions (Preview, ledger 9)

| Component | Version |
|-----------|---------|
| Compact toolchain | 0.36.1 |
| Compact language | 0.28.0 |
| Compact runtime | 0.21.0 |
| Proof server | 9.0.2 |
| Wallet SDK | 2.0.1 |
| Midnight.js | 5.0.1 |
| DApp connector API | major 4 |

Install the compiler yourself:

```bash
curl --proto '=https' --tlsv1.2 -LsSf https://github.com/midnightntwrk/compact/releases/latest/download/compact-installer.sh | sh
compact update 0.36.1
```

Proof server (requires Docker):

```bash
docker run -p 6300:6300 -e MIDNIGHT_PROOF_SERVER_VERBOSE=true midnightntwrk/proof-server:9.0.2
```

## Set up a private wallet (no Lace required for the desk)

The desk path uses the Wallet SDK. You do not need the Lace extension to create, fund, register DUST, and test on this site.

### Option A — Browser desk wallet (recommended for first test)

1. Open the site and select **Person 1 · Midnight Preview**.
2. On Start or the wallet panel, press **Generate Preview wallet**.
3. The browser derives an HD wallet (`m/44'/2400'/0'/0/0`, NightExternal) and shows the unshielded address.
4. Copy the address. The 24-word phrase is shown once for optional export. It never leaves the tab and is never sent to any server. There is no public paste field.
5. Keep the tab open while you fund it.

### Option B — Lace or 1AM extension (if you prefer)

1. Install Lace (or 1AM) and switch the network to **Preview**.
2. Create or import a wallet.
3. On the site, press **Connect Lace / 1AM**. The connector looks for `window.midnight` with API major 4.
4. Approve the connection. The site reads the unshielded address and DUST balance. It does not ask for your seed.

Both paths produce a real Preview address you can fund.

## Get tNIGHT and generate DUST

Holding tNIGHT does not pay fees. You must register for DUST generation.

1. Open the Preview faucet: https://midnight-tmnight-preview.nethermind.dev/
2. Paste your unshielded address, complete the captcha, and claim. 5000 tNIGHT is typical for testing.
3. Wait for the indexer to show the balance (a few minutes).
4. In the site wallet panel press **Generate tDUST** (or the equivalent in Lace).  
   First registration is retroactive: DUST is generated for the tNIGHT you already hold.  
   Subsequent spends wait for the DUST sync to catch up (the indexer applies blocks progressively).
5. Confirm the panel shows a non-zero DUST balance before you try a second transaction.

## Test the full flow as a customer / developer

1. **Seal without a wallet**  
   Open Products → Seal files. Press Cut epoch. The browser signs with ML-DSA-65 + SLH-DSA-SHA2-128s, wraps with ML-KEM-768, and binds with a SHA-256 chain. Download the public JSON. No wallet, no proof server.

2. **Verify**  
   Open Products → Verify a seal. Paste the JSON. Both signature families and the hash chain are checked locally.

3. **Connect and read balance**  
   Use the desk wallet or Lace. The panel shows tNIGHT and DUST. Registration (if needed) is one click.

4. **Anchor a digest**  
   After DUST is available, run any service that submits a native transfer of a digest. Success is an indexer link. The post-quantum signature stays in the browser; the chain only sees the digest transfer.

5. **Membership rehearsal**  
   Open Membership. Enroll leaves, prove once, download the receipt. This is a browser SHA-256 Merkle tree. The Compact circuit is public but not yet deployed; a proof server is required for an on-chain call.

6. **Developer checks**  
   - Confirm the commitment cell stores only the 32-byte digest (see above).  
   - Compile the public sources yourself with toolchain 0.36.1.  
   - Compare verifier-key hashes in `/papers/compact-build.json`.  
   - The membership circuit uses a different domain-separated hash than the epoch desk.

## Honest limits

- No Docker in the public Vercel build, so the proof server is not running there. Local proving of membership or full contract calls requires you to run proof server 9.0.2 yourself.
- The live Preview commitment cell was deployed from an earlier source. The public sources now match the language version and compile cleanly; bytecode identity is documented but not cryptographically proven in this deployment.
- DUST generation can lag. If a transfer fails with InsufficientFunds, wait for the indexer progress to advance and retry.
- The desk never asks you to paste a seed phrase into a form. Export is one-time and local.

## Quick links

- Commitment cell facts: `/papers/midnight-commitment.json`
- Epoch source: `/papers/epoch-commit.compact`
- Membership source: `/papers/member-allowlist.compact`
- Compile record: `/papers/compact-build.json`
- Faucet: https://midnight-tmnight-preview.nethermind.dev/
- Docs: https://docs.midnight.network/

This seat is Preview only. Nothing here is mainnet.
