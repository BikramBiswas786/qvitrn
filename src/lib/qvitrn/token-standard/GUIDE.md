# Q-VITRN asset standard

One hybrid rule, four profiles. A state change is accepted only when ML-DSA-65 and Ed25519 both verify the same intent. Either signature alone is `hybrid_signature`. The Midnight account that pays the fee is still classical. Compact does not verify ML-DSA-65. This is not mainnet.

| Who | Profile | What they create | What the ledger stores |
|---|---|---|---|
| Bank, treasury, PSU payment desk | `qvitrn-token-1` | A fungible balance | Supply, balances, allowances |
| Artist, NFT collection | `qvitrn-nft-1` | One unique work | Owner and a metadata commitment. Not the file. |
| Lab batch, edition, ticket class | `qvitrn-sft-1` | A quantity of one token id | That token id's supply and balances. Another id does not move. |
| Research lab, biotech, journalist, activist | `qvitrn-data-1` | An evidence or data package | SHA-256, byte length, encryption profile, locator commitment, access and recovery policy. Not the file. Not a claim that the file is true or legally owned. |

Pretzel (`qvitrn-token-pretzel-1`) is the profile for fungible, NFT, semi-fungible, and data intents. Pretzel-(4,4) is a 1,361-byte signature and a 1,742-byte public key in the published research code. That code is not audited, and it builds only on Apple silicon. `contracts/qvitrn-pretzel.compact` checks Ed25519 and stores a commitment of the Pretzel public key. It does not verify the lattice signature. On this machine a spend is refused until that verifier is linked. The proof-wrapped verifier (`qvitrn-token-proof-1`) is named and not implemented. REV is not ML-DSA.

A key is `created`, then `registered`, then `active`. Only an active key spends. Rotation, suspension, and revocation are explicit. An AI agent does not get the owner key. `openAgent` binds the assets, operations, amount, expiry, recipients, and emergency key. The agent cannot change that policy.

REV sits in front of those four profiles. It does not replace them. `openRev` binds a 32-byte root to the same officer. `applyWithRev` refuses the move until that root opens and the old ML-DSA-65 plus Ed25519 signatures still verify. A fungible root does not authorize a data record. The file stays off the ledger.

```js
import { applyWithRev, openRev, conformanceOfficer, openData } from "./src/lib/qvitrn/token-standard/index.mjs";

const lab = openRev("qvitrn-data-1", conformanceOfficer());
const archive = openData({
  chainId: "midnight:preview",
  contract: "qvitrn-rev-family",
  assetId: "QV-REV-LAB",
  name: "Lab notebook",
  officerKeyIds: [lab.officer.keyId],
  threshold: 1,
});
```

`qvitrn-token-1` is unchanged. `qvitrn-token-2` is a separate standard for a fungible balance, an NFT, a semi-fungible lot, and a data commitment. A move is accepted only when ML-DSA-65 and Ed25519 both verify that intent. The ML-DSA-65 check is `@noble/post-quantum` in this process. Compact does not run it. Pretzel does not build on this machine, so it is not part of token 2. `publicStatement()` is the wording that matches the code. It does not say the standard is first, finished, or on mainnet.

```js
import { publicStatement, token2Demo } from "./src/lib/qvitrn/token-standard/index.mjs";
token2Demo();
publicStatement();
```


```bash
node src/lib/qvitrn/token-standard/use.mjs
node --test src/lib/qvitrn/token-standard/*.test.mjs
```

```js
import { bindProfile, conformanceOfficer, openData, applyData, signProfile, publicKeysOf } from "./src/lib/qvitrn/token-standard/index.mjs";

const lab = bindProfile(conformanceOfficer(), "qvitrn-data-1");
const archive = openData({
  chainId: "midnight:preview",
  contract: "qvitrn-asset-family",
  assetId: "QV-LAB",
  name: "Lab notebook",
  officerKeyIds: [lab.keyId],
  threshold: 1,
});
const anchor = {
  standard: "qvitrn-data-1",
  version: 1,
  asset_class: "data",
  intent: "anchor",
  enforcement: "application",
  chain_id: archive.chainId,
  contract: archive.contract,
  asset_id: archive.assetId,
  token_id: "notebook-1",
  nonce: 0,
  created_at: 1_700_000_000,
  expires_at: 1_700_003_600,
  previous_state_hash: archive.stateHash,
  from_key_id: archive.treasury,
  to_key_id: lab.keyId,
  content_hash: "ef".repeat(32),
  hash_algorithm: "sha-256",
  byte_length: "4096",
  package: "qht-pack-1",
  encryption: "sealed-v1",
  locator_commitment: "12".repeat(32),
  access_policy: "34".repeat(32),
  recovery_policy: "56".repeat(32),
  rights: "cd".repeat(32),
};
const signatures = signProfile(anchor, lab, "qvitrn-data-1");
const anchored = applyData(archive, anchor, [{
  keyId: lab.keyId,
  publicKeys: publicKeysOf(lab),
  signatures,
}], 1_700_000_000);
```

`anchored.ok` is true. `anchored.state.records["notebook-1"]` has `contentHash` and no file. Adding a `content` field is refused with `content`. Zeroing the Ed25519 signature is `hybrid_signature`.

NFT calls are `openCollection` and `applyNft` (`mint`, `transfer`, `burn`, `approve`, `lock`, `unlock`, `metadata`, `rights`). Semi-fungible calls are `openSemi` and `applySemi` (`issue`, `transfer`, `burn`), and the intent must carry `token_id`. Fungible calls are below and are unchanged.

`receiptOf(state, intent, applied)` says `enforcement: "application"` and `mainnet_eligible: false`. Do not relabel that receipt as a chain-verified ML-DSA check.

The fungible profile below is the reference. Its key id, its 14-byte context, and its vectors are not reused by the other three.

## Fungible profile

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
