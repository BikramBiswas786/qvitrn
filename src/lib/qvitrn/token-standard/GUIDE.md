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
| `applyAsset(state, intent, approvals, now)` | Issues, transfers, approves, draws, or burns. |
| `auditAsset(genesis, events)` | Replays the receipt. |
| `publicAsset(state)` | Supply, balances, commitment, desk id. No secrets. |

`name`, `ticker`, and `decimals` are required. `registryRecord(state)` returns them. Decimals are an integer from 0 to 18. This matches the identity fields in the open token-registry problem statement, [PR 104](https://github.com/midnightntwrk/midnight-improvement-proposals/pull/104). That pull request is not merged and has no MPS number yet.

A user repository checks this standard by running `node verify-qvitrn.mjs` with `QVITRN_ROOT` pointed here. That repository does not own the standard. Q-VITRN does.

## What Preview can verify

`contracts/qvitrn-token.compact` circuit `register` calls `ed25519Verify`. Compact on ledger 9 has that primitive. It has no ML-DSA-65 verifier. The circuit stores a 32-byte commitment of the ML-DSA public key and does not check the ML-DSA signature. The application still requires both signatures before a balance moves.

Preview has executed `register`. Contract `d7a49c40bbece5c0d9dbd9b973edc708d657d3ae5f3e8f2405e54f551edb89a5`, transaction `27e9613abd4d0d8ec7f8f96dc95126fa69017d8c37205108023429d430411174`, block 353465. The indexed state has `checked` true and binding `5c23e4fb08bcd36e529fd4768296f321fd262deb91911ce0ad75f746d479b12a`. That is one Ed25519 signature over the registry binding. It is not an ML-DSA-65 check. It did not move tNIGHT. It is not mainnet and it is not an MIP.

The older Preview contract `671410eb82d1d8b5207972c0f8831dda380be6b61bb287d56ff93bd040d07006` is a different contract. It does not verify these signatures.

## Business run

The last run of the demo passed 8 of 8. Evidence: `src/lib/qvitrn/token-standard/evidence/business.json`.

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

## What this does not do

The Midnight account that submits a transaction is still classical. Preview contract `671410eb82d1d8b5207972c0f8831dda380be6b61bb287d56ff93bd040d07006` does not verify these signatures. This standard does not move tNIGHT. It is not mainnet.

A behavior change requires `VERSION + 1` in `ledger.mjs` and a new demo run.
