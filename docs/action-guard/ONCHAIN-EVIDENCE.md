# Action Guard on Midnight: working evidence and how to check it

Checked against the Midnight Preview indexer on 2026-11-21. No hash in this file is inferred. Each row was read back from the indexer, and the seal JSON was found in both the transaction raw bytes and the contract state.

Network: Midnight Preview.
Indexer: `https://indexer.preview.midnight.network/api/v4/graphql`
Explorer: `https://midnight-preview.subscan.io/extrinsic/0x<hash>`
Desk wallet that paid the DUST fee: `mn_addr_preview13grkh40pnfs2ngm8592p8t32kfra94rk64p5ph5ar7wewf03x2kqp8tmxz`

## What is on chain

Each seal is a `ContractDeploy`. The initial contract state is the seal JSON. The same JSON is inside the extrinsic raw. This is not a Hedera topic message and not a naked tNIGHT transfer. A transfer has no message field. A contract deploy does, because the state is part of the transaction.

The classic seal, read from transaction `83faa5758341f1dc8f360ad0b72dd5747d683f890dfbf53ccdda5038bd35e3c0` and from contract `c108a8a8af3393bd20757b2293801320e193575c65866c42ea91cec379d7f9f4` at block 205377:

```json
{"v":"qv-action-guard-anchor@1","kind":"seal","model":"classic","deskId":"bikram/biswas","evidenceDigest":"db3d751be07f2611c5e346cbfd65110f07c103034ce66b4979cb5f6a6960a10b","repository":"BikramBiswas786/qvitrn-action-guard-demo","pullRequest":null,"baseCommit":"8ad6507ddbd3f81048937a9f12482ed5f19f6225","headCommit":"b9fba125c39cbdf5bb1bb4d5f7ff0aa4a4a0334a","patchDigest":"sha384:75a9ccc3b15d3020f87693236177ac4a2e39af58b422a21e313cbf97ce84a4feb4fd065f791bee995aa20084fec2acc4","decision":"PROPOSED","reasons":["POLICY_ALLOW"],"policy":"private-policy@private-policy-desk","sealedAt":"2026-11-21T07:55:00.000Z"}
```

That is the object a checker can see on chain. The chain stores it. The chain does not recompute the patch digest, and it does not check that the desk id is a GitHub account.

## Verified seals

| Seal | Block | Transaction | Contract | In raw | In state |
|---|---|---|---|---|---|
| classic | 205377 | `83faa5758341f1dc8f360ad0b72dd5747d683f890dfbf53ccdda5038bd35e3c0` | `c108a8a8af3393bd20757b2293801320e193575c65866c42ea91cec379d7f9f4` | yes | yes |
| new | 205388 | `7500497655f91cc01b9fc2a79ba456ddcf0fb0aefe296bc7fb28c649e42382ca` | `9c9d1699da6faab93d0e4c7303c53dd8357d46d1b95ebde1af313165a6d6e7c8` | yes | yes |
| both | 205399 | `fbdbd0194a33f3304f500cb44a531c951bae476c01f9d981ac1114c2b5e411a4` | `561decb38ec04ef7b870de74408f7d828b708cb8c629f285b8fcf0601bb7468a` | yes | yes |
| hybrid | 205410 | `7c499c3af44409f06537f1b69a08044f103ead820079a5f3e00a6cde61ba0184` | `25b1c9e39e8054f045bd43840c5354ffb200354dd53b299d963ac15145825da3` | yes | yes |
| everything | 205421 | `f2fae613707305b74daf09fe529e899aeecd71e85de1ca091d49045ae34e8cfa` | `e71fd40d66acee083ce2796262707ae4c3cc3073bf8eb325cfa69ec307392ae9` | yes | yes |
| on-chain | 205432 | `b7470eb033c9f286f391f89616d5b65cddacfcf05dfa934418b005a9f396a104` | `bd0c7f30efd6d0a52a41e15a38c32594fa3b938658f8e70024a8b4907bf5ee92` | yes | yes |
| commit | 205443 | `24787ed2743933e7433768ccd6523486683ed0bedc5707c68c5be0eeea1a698a` | `a23410e45f0bb2481a903eb6f88e183b57e1385ade8b345653fb52d51e0a619a` | yes | yes |
| pull-request | 205454 | `8402a9965fc86bb5c0c5244f2bee621fcda1c503e41c9836e4fa6812fd9aae05` | `f6f7f91408dca1fd5b9cd96915b7e595cfe0b22a79fd5852dfbdd43ecc02bb76` | yes | yes |
| merge-allowed | 205465 | `bdfea9b429e5893606723956a65b21a46053c6a6816da6aafe312dc4cc0b1e44` | `d1b090e969ed8327d1be6a61193d9290cd856804e0d9bad645b3802b492e501b` | yes | yes |
| publish-check | 205476 | `afec9f8e5c72cab07e66628bc87f80d324b33ef8513a3d8a021922f8c09f3c26` | `b646c06dc4b6b4211cdfb9dd4b28bad1e4c50a8b9b2b7453e3adcab9eafeb5d0` | yes | yes |

Explorer links are `https://midnight-preview.subscan.io/extrinsic/0x` plus the transaction hash. Subscan shows a contract deploy. It does not pretty-print the JSON the way a Hedera topic message box does. The JSON is in the raw and in the contract state, which the indexer returns.

## How a person checks it

Three independent checks. Any one is enough to see the seal. Doing all three is stronger.

### 1. Contract state (clearest)

Ask the indexer for the contract. The state hex contains the UTF-8 JSON.

```graphql
query {
  contract(address: "c108a8a8af3393bd20757b2293801320e193575c65866c42ea91cec379d7f9f4") {
    address
    state
    stateAt { height hash }
  }
}
```

Decode `state` as hex, then as UTF-8. Search for `qv-action-guard-anchor@1`. For the classic seal the state was written at block 205377, the same block as the deploy. `stateAt` is the block the indexer last saw that state in.

### 2. Transaction raw

```graphql
query {
  transactions(offset: { hash: "83faa5758341f1dc8f360ad0b72dd5747d683f890dfbf53ccdda5038bd35e3c0" }) {
    hash
    block { height }
    raw
    contractActions { __typename address }
  }
}
```

Decode `raw` the same way. The first action is a `ContractDeploy` whose address matches the contract above. The raw of the classic transaction is 10829 bytes and contains the desk id and the evidence digest.

### 3. Explorer

Open the extrinsic on Subscan. Confirm the hash and the block. Then use check 1 or 2 for the text, because Subscan does not render the state cell as a message field.

A curl one-liner for check 1:

```bash
curl -s https://indexer.preview.midnight.network/api/v4/graphql \
  -H 'content-type: application/json' \
  -d '{"query":"{ contract(address: \"c108a8a8af3393bd20757b2293801320e193575c65866c42ea91cec379d7f9f4\") { state stateAt { height } } }"}' \
| python3 -c 'import sys,json; s=json.load(sys.stdin)["data"]["contract"]["state"]; b=bytes.fromhex(s[2:]); print(b[b.find(b"qv-action-guard"):b.find(b"}")+1].decode())'
```

## What the chain proves, and what it does not

| Fact | On chain? |
|---|---|
| This exact JSON was written in a Preview transaction | yes |
| The desk id and the evidence digest are inside that JSON | yes |
| A contract address holds that JSON as its state | yes |
| The wallet paid DUST to submit it | yes |
| An approved signer sealed it, without naming which one | no |
| The evidence digest matches a real GitHub patch | no |
| A GitHub check run was published | no, for these ten |

Anyone who can pay DUST can deploy a contract whose state is any JSON. These ten records prove the text was written. They do not prove who was allowed to write it, and they do not prove the patch bytes. That is the gap the membership proof closes.

## The missing check: an anonymous membership proof

The right Midnight answer is not a message field. It is a proof that the sealer is on an approved roll, without saying which member.

The pattern, from the Midnight docs and the two public walkthroughs:

- The admin inserts leaf hashes into a `HistoricMerkleTree`. Only the leaf goes on chain. The secret and the nonce stay with the member.
- A leaf is a domain-separated hash of a secret and a nonce. The path type is `MerkleTreePath<n, Bytes<32>>`: a leaf plus `n` sibling entries. The runtime type is documented at [MerkleTreePath](https://docs.midnight.network/api-reference/compact-runtime/interfaces/MerkleTreePath).
- The circuit takes the path as a witness, recomputes the root with `merkleTreePathRoot`, and checks it against the tree with `checkRoot`. The leaf is not disclosed. The public result is "some approved leaf", not "this leaf".
- A nullifier is a second domain-separated hash of the same secret. The circuit refuses a nullifier already in a `Map` or a `Set`, then inserts it. The same proof cannot be used twice. The nullifier does not name the member.
- Bind the path to the secret. Without `path.leaf == recomputedLeaf`, anyone who can see a published leaf can reuse someone else's path. The Midnight docs call this out under private data.

Sources, not copied here:

- [Anonymous membership proofs on Midnight](https://dev.to/iamharrie/anonymous-membership-proofs-on-midnight-allowlists-voter-rolls-and-gated-access-49bc) — HistoricMerkleTree, leaf from domain + secret + nonce, nullifier map.
- [ZK membership proofs on Midnight](https://dev.to/tusharpamnani/zk-membership-proofs-on-midnight-1e29) — same idea: root public, secret and path private, nullifier is what the verifier sees.
- [Keeping data private](https://docs.midnight.network/concepts/how-midnight-works/keeping-data-private) — commitment/nullifier pattern and the path-binding warning.
- Docs index for an agent: `https://docs.midnight.network/llms.txt`.

The published source for this desk is `contracts/seal-allow.compact` and `public/papers/seal-allow.compact`. `anchor(deskId, evidenceDigest)` checks the roll in private and would write those two public fields plus a nullifier. It is compiled with toolchain 0.36.1. It has no Preview address. The ten seals above are evidence deploys, not calls to `seal-allow`. Do not treat them as a membership proof.

## Options, ranked

1. **What is live today.** Deploy a contract whose state is the seal JSON. Anyone can read it from `contract.state` or from `transactions.raw`. This is what the ten rows are. Best when the product must show the full JSON, the way a Hedera topic message does.
2. **What Midnight is for.** Deploy `seal-allow` (or the same pattern from the walkthroughs) and call `anchor` with a membership proof. The receipt says an approved signer sealed this desk and this digest. Nobody learns which signer. Needs a proof server on loopback to deploy and to prove the call.
3. **Both.** Keep the evidence deploy for the readable JSON, and add a second call that spends a nullifier against the roll. The first is the content. The second is the authorization. Neither replaces the other.
4. **What not to use for content.** An unshielded tNIGHT self-transfer. It pays a fee and returns a hash. It has no message field, so the explorer cannot show the desk id or the digest.

## How to reproduce the check

Pick any row. Query the indexer for that hash and that contract address. Decode the hex. Confirm the JSON contains `deskId` `bikram/biswas` and `evidenceDigest` `db3d751be07f2611c5e346cbfd65110f07c103034ce66b4979cb5f6a6960a10b`. If either field is missing, the row in this file is wrong. As of this check, none are.
