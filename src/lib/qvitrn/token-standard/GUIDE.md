# Q-VITRN token standard

This is the token interface in the private Q-VITRN repository. It is not a separate project and it is not an MIP. The repository stays private. A developer you invite uses this folder:

`src/lib/qvitrn/token-standard`

```bash
node src/lib/qvitrn/token-standard/demo.mjs
node --test src/lib/qvitrn/token-standard/*.test.mjs
```

Import from `src/lib/qvitrn/token-standard/index.mjs`.

## What is different

The holder of a treasury is a desk, not a wallet phrase and not one officer's key. The desk id is the hash of the officer key ids and the threshold. Two officers must each sign with ML-DSA-65 and Ed25519. One officer cannot issue or pay. A supplier who receives a balance holds it with their own hybrid key and can spend it alone. A processor can draw only an approved amount.

Another business does not need this application. They receive the opening state and the signed events and call `auditAsset`. A changed amount fails the replay.

## Calls

| Call | What it does |
|---|---|
| `createOfficer()` | ML-DSA-65 and Ed25519. No phrase. |
| `openAsset({ officerKeyIds, threshold, assetId, commitment })` | Opens a balance. `threshold: 2` for a treasury. |
| `signToken(intent, officer)` | Both signatures over the same canonical intent. |
| `hybridBalanceGate()` | Issues 1 only when both verify. Either signature alone is `hybrid_signature`. |
| `applyAsset(state, intent, approvals, now)` | Issues, transfers, approves, draws, or burns. |
| `auditAsset(genesis, events)` | Replays the receipt. |
| `publicAsset(state)` | Supply, balances, commitment, desk id. No secrets. |

`name`, `ticker`, and `decimals` are required. `registryRecord(state)` returns them. Decimals are an integer from 0 to 18. This matches the identity fields in the open token-registry problem statement, [PR 104](https://github.com/midnightntwrk/midnight-improvement-proposals/pull/104). That pull request is not merged and has no MPS number yet.

A user repository does not trust this library's own flag. It verifies each ML-DSA-65 signature and each Ed25519 signature with its own code, as a bank, a supplier, and an auditor. A signature from only one algorithm does not move a balance. It also recomputes the ML-DSA-65 public key committed on Preview and checks that the indexer state contains that commitment. Preview still does not verify the ML-DSA-65 signature. Run `node audit-as-users.mjs` and `node verify-qvitrn.mjs` in that repository, with `QVITRN_ROOT` pointed here.

## What Preview can verify

`contracts/qvitrn-token.compact` circuit `register` calls `ed25519Verify`. Compact on ledger 9 has that primitive. It has no ML-DSA-65 verifier. The circuit stores a 32-byte commitment of the ML-DSA public key and does not check the ML-DSA signature. The application still requires both signatures before a balance moves. `hybridBalanceGate` accepts an issue of 1 when ML-DSA-65 and Ed25519 both verify. The same intent with a zeroed or one-bit-flipped ML-DSA signature is refused. The same intent with a zeroed or one-bit-flipped Ed25519 signature is refused. The reason is `hybrid_signature`. The balance does not change. Preview does not perform this check.

The one-shot Preview contract is `5340d6a25e57f4fc8ef2aed88d0e051f562cb80447d5e0df9eb13492b2e5f790`. Register transaction `36ec4e1d83cdaa1ca73ea9a72adf89156124c829700e1d77397f6c10bb19b49e`, block 354018. Indexed state: `checked` true, binding `4b4ebca828ce6ee47d440680c71f82c28f7df6892c2f19f840e41a458ec86ee7`. A second `register` against that state fails with `already registered`. That is one Ed25519 signature over the registry binding. It is not an ML-DSA-65 check. It did not move tNIGHT. It is not mainnet.

The business receipt in this folder is opened against that contract. The phrase contract `671410eb82d1d8b5207972c0f8831dda380be6b61bb287d56ff93bd040d07006` is a different contract. It does not verify these signatures.

## Business run

The last run of the demo passed 10 of 10. Evidence: `src/lib/qvitrn/token-standard/evidence/business.json`.

| Id | Result |
|---|---|
| bank-01 | One officer was refused, reason `threshold`. |
| bank-02 | Two officers issued 1000000 of `QV-CREDIT`. |
| bank-03 | Two officers paid a supplier 40000. |
| bank-04 | The supplier paid a client 15000 with one hybrid key. |
| bank-05 | A processor drew 5000 and no more. |
| bank-06 | Replay produced the same state hash. |
| bank-07 | Changing the issued amount failed the replay. |
| bank-08 | The public record has the supply and no secret. |
| bank-09 | ML-DSA-65 alone was refused, reason `hybrid_signature`. The supplier balance stayed 25000. |
| bank-10 | Ed25519 alone was refused, reason `hybrid_signature`. The client balance stayed 15000. |

## What this does not do

The Midnight account that submits a transaction is still classical. This standard does not move tNIGHT. It is not mainnet. Compact still cannot check ML-DSA-65. Both signatures are required in this library before a balance moves.

A behavior change requires `VERSION + 1` in `ledger.mjs` and a new demo run.
