# Using QHT-PQ-1

This is the user-side guide for the hybrid token standard in this private repository. It is not an MIP. The Midnight Preview contract does not verify these signatures.

## Run the checks

From the repository root:

```bash
node src/lib/qht-pq/e2e-users.mjs
node --test src/lib/qht-pq/*.test.mjs
```

The first command writes `src/lib/qht-pq/evidence/user-e2e.json`. The last run recorded 17 of 17 checks passed. Key-id prefixes in that file change on the next run because each owner key is generated in the process. The check ids do not change.

Import the same calls from `src/lib/qht-pq/index.mjs`. Do not start from a 32-word phrase. `phraseRejected()` throws if you pass one. Do not reuse a wallet seed.

## What a developer calls

| Step | Call | Pass condition |
|---|---|---|
| Owner | `generateHybridOwner()` | ML-DSA-65 public key is 1952 bytes. Ed25519 public key is 32 bytes. |
| Mint, list, transfer, revoke | `applyHybrid` or `hybridMint` | Both signatures verify. ML-DSA alone returns `profile`. |
| Purchase | Buyer `signHybrid` on the intent. Seller ML-DSA and Ed25519 over the same intent, attached after signing. | Missing seller Ed25519 returns `seller_hybrid`. |
| File | `sealArtifact` / `openArtifact` | ML-KEM-768 and X25519. A different recipient cannot open it. |
| Public record | `publicView` | Token id, status, owner key id, commitment, price, nonce. No plaintext, phrase, or secret. |
| Preview anchor | `previewWitness(publicKey)` | 32 bytes. The chain stores a hash of it. The chain does not verify ML-DSA. |
| Recovery | `proposeRecovery`, `cancelRecovery`, `completeRecovery` | Two of three guardians, then a timelock. One guardian returns `quorum`. |
| Adapter | `assertAdapter` | `verifiesPqSignatures: false` for Preview. `true` without a verifier throws. |

A behavior change requires `STANDARD.version + 1` and a new test vector. Do not change the domain strings in place.

## Business checks in the evidence file

| Id | Desk | What the user did | What passed |
|---|---|---|---|
| lab-01 | Research lab | Tried a 32-word phrase as the owner | Rejected |
| lab-02 | Research lab | Minted assay token `lab-assay-14` | Status `owned`. Signatures 3309 and 64 bytes |
| lab-03 | Research lab | Read the public record | Plaintext and phrase are absent |
| lab-04 | Research lab | Built the Preview witness from the ML-DSA key | 32 bytes. `chainVerifiesPq` is false |
| lab-05 | Research lab | Sealed the assay for one reader | That reader opened it. A stranger did not |
| lab-06 | Research lab | Transferred the assay to a partner key | Owner key id changed |
| bank-01 | Bank | Listed file token `bank-file-7` | Status `listed`, price 25000 |
| bank-02 | Bank | Buyer and seller both signed the purchase | Owner key id moved to the buyer |
| bank-03 | Bank | Dropped the seller Ed25519 signature | Refused, reason `seller_hybrid` |
| news-01 | Newsroom | Sealed a source note to the editor | The token record does not contain the note. The editor can open it |
| gov-01 | Government program | One guardian tried to rotate credential `program-credential-9` | Refused, reason `quorum` |
| gov-02 | Government program | Two guardians proposed a new owner | Timelock started |
| gov-03 | Government program | Current owner cancelled | Owner unchanged |
| gov-04 | Government program | Guardians tried to finish early | Refused, reason `timelock` |
| gov-05 | Government program | Two guardians finished after the timelock | Owner key id moved |
| gov-06 | Government program | Holder revoked the credential | Status `revoked` |
| dev-01 | Developer | Submitted ML-DSA without Ed25519 | Refused, reason `profile` |

## What this run does not prove

- The Preview contract at `671410eb82d1d8b5207972c0f8831dda380be6b61bb287d56ff93bd040d07006` does not verify ML-DSA-65 or Ed25519.
- The bank purchase above did not move tNIGHT. It is the token state transition only.
- The file bytes never enter the token record. Losing the recipient key means losing the file. Recovery rotates the owner key. It does not decrypt an old file.
- This is not mainnet and not an official Midnight improvement proposal.
