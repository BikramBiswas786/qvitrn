# Q-VITRN hybrid chain file

Status: this bytecode is deployed on Preview. Register and spend are not.

This file is the contract, the rule, and the evidence. It does not claim a ledger update.

## Rule

One `spend` changes state only after both of these pass:

1. The witness is the Keccak-256 preimage of the registered key: `keyOf(secret) == keyHash`.
2. Ed25519 verifies the same intent, including the next key hash.

Ed25519 is not optional and it is not removed. If Ed25519 is later broken, an attacker who only forges that signature still fails the preimage check. A holder who still has both keys can spend.

Every spend must pass a next key hash. An empty next key is refused (`next key`). A next key equal to the current commitment is refused (`reused key`). The current secret is a witness for that transition only. It is not written. `keyHash` becomes the next commitment in the same transition, so the opened secret is not reused.

Assets in the same transition: fungible `issue` and `transfer`, `nft`, `sft`, and `data`.

This circuit does not verify Pretzel. It does not verify ML-DSA-65. The post-quantum assumption is Keccak-256 preimage resistance. Ed25519 is classical.

## Compile evidence

```
compiler: 0.36.1
proofServer: 9.0.2
k: 17
registerProverBytes: 276839502
spendProverBytes: 276844480
verifierBytes: 3225
registerInstructions: 320
spendInstructions: 491
assets: fungible,nft,sft,data
pq: keccak256-preimage
ed25519: verified-in-circuit
ed25519Mode: both checks stay; Ed25519 is not optional and is not removed
keyRotation: every spend requires a fresh non-empty next key hash, covered by the same Ed25519 intent; the current secret is not reused
mandatoryRotationCompiled: true
compiledAt: 2026-12-02
previousSpendProverBytes: 276844244
previousSpendInstructions: 480
previousProofBytes: 10588
previousProofSha256: d3e55109ab00bcf242d2032f0d0dc26527aca340a49c40e264095d96c6485074
previousProvingTime: 107.546
previousProofNote: that proof is of the optional-rotation circuit, not this one
check: not re-run against the 491-instruction circuit
onChain: deploy-only
onChainReason: Preview accepted the deploy of this bytecode. Register and spend were not proved. The proof server was killed at about 3.86 GiB RSS on a 4 GiB machine with no swap.
previewAddress: 7ee02b4c8dc1cd5df5f29e54e876df88c5be576254bcd865ff49f66ad6c23320
previewDeployTx: 004230590333afd62907fda28a8e0890f0cc3a81e0e77ead9bebf81696c7f42654
previewRegisterTx: none
previewSpendTx: none
previewPreviousAddress: 25fef0599242b650adff4d56f52c02c71a23aad7b3e1128f1d4deba5f01966bc
previewPreviousNote: that address is the optional-rotation circuit; it is not this bytecode
pretzel: false
mlDsa: false
```

Keys from that compile, not committed (each prover key is about 264 MB):

- `/tmp/qvitrn-hybrid-rot/keys/register.prover` 276,839,502 bytes
- `/tmp/qvitrn-hybrid-rot/keys/spend.prover` 276,844,480 bytes
- both verifier keys 3,225 bytes

The 10,588-byte proof (SHA-256 `d3e55109ab00bcf242d2032f0d0dc26527aca340a49c40e264095d96c6485074`, 107.546 seconds) is the previous 480-instruction circuit. It is not a proof of this 491-instruction circuit, and it was not submitted.

## Preview

This bytecode was deployed. A Preview node accepted the deploy transaction. It has not accepted `register` or `spend`.

| Item | Value |
|---|---|
| Address | `7ee02b4c8dc1cd5df5f29e54e876df88c5be576254bcd865ff49f66ad6c23320` |
| Deploy transaction | `004230590333afd62907fda28a8e0890f0cc3a81e0e77ead9bebf81696c7f42654` |
| Indexed | yes, `contract(address)` returns this address |
| Register | not submitted. Proof server killed at about 3.86 GiB RSS |
| Spend | not submitted |
| Machine | 4 GiB RAM, no swap |

The deploy proves the constructor, which sets `ready` to false. It does not prove the Keccak-256 preimage or the Ed25519 check. Those asserts are in `register` and `spend`. Until one of those transactions is accepted, this is not a chain-enforced hybrid spend.

Earlier address `25fef0599242b650adff4d56f52c02c71a23aad7b3e1128f1d4deba5f01966bc` is the previous circuit. An empty next key was still allowed there. It is not this bytecode, and register was not accepted on it either.

Dust on the funding wallet read `49973803606910201253` before the register attempt.

## Other contract files

- `HbarQvusdSwap.sol`: a Solidity file. It is not the Midnight Compact hybrid circuit.
- `LatticeCage.sol`: a Solidity file. It is not the Midnight Compact hybrid circuit.
- `PQFaucet.sol`: a Solidity file. It is not the Midnight Compact hybrid circuit.
- `PQFaucet2.sol`: a Solidity file. It is not the Midnight Compact hybrid circuit.
- `PQSpendGate.sol`: a Solidity file. It is not the Midnight Compact hybrid circuit.
- `PQSpendGate2.sol`: a Solidity file. It is not the Midnight Compact hybrid circuit.
- `ServicePass.sol`: a Solidity file. It is not the Midnight Compact hybrid circuit.
- `bind-hash.compact`: an earlier Compact experiment. It is not the Keccak-256 preimage plus Ed25519 spend.
- `epoch-commit.compact`: an earlier Compact experiment. It is not the Keccak-256 preimage plus Ed25519 spend.
- `member-allowlist.compact`: an earlier Compact experiment. It is not the Keccak-256 preimage plus Ed25519 spend.
- `pretzel-hybrid.compact`: not this standard. Compact did not produce a native Pretzel or ML-DSA-65 verifier that fits.
- `pretzel-native.compact`: not this standard. Compact did not produce a native Pretzel or ML-DSA-65 verifier that fits.
- `pretzel-row.compact`: not this standard. Compact did not produce a native Pretzel or ML-DSA-65 verifier that fits.
- `pretzel-rows2.compact`: not this standard. Compact did not produce a native Pretzel or ML-DSA-65 verifier that fits.
- `pretzel-rows3.compact`: not this standard. Compact did not produce a native Pretzel or ML-DSA-65 verifier that fits.
- `qht.compact`: an earlier Compact experiment. It is not the Keccak-256 preimage plus Ed25519 spend.
- `qv-data-nft.compact`: an earlier Compact experiment. It is not the Keccak-256 preimage plus Ed25519 spend.
- `qvitrn-hybrid.compact`: the contract embedded below. This is the only circuit that is the hybrid standard.
- `qvitrn-pretzel.compact`: not this standard. Compact did not produce a native Pretzel or ML-DSA-65 verifier that fits.
- `qvitrn-rev.compact`: an earlier Compact experiment. It is not the Keccak-256 preimage plus Ed25519 spend.
- `qvitrn-token.compact`: an earlier Compact experiment. It is not the Keccak-256 preimage plus Ed25519 spend.
- `seal-allow-v2.compact`: an earlier Compact experiment. It is not the Keccak-256 preimage plus Ed25519 spend.
- `seal-allow.compact`: an earlier Compact experiment. It is not the Keccak-256 preimage plus Ed25519 spend.
- `seal-bind.compact`: an earlier Compact experiment. It is not the Keccak-256 preimage plus Ed25519 spend.

## Contract

```compact
pragma language_version 0.28.0;

import CompactStandardLibrary;

// One Compact transition. Both checks stay.
// Keccak-256 preimage of the registered key, and Ed25519 over the same intent.
// Ed25519 is not optional. A future break of Ed25519 does not move funds:
// the attacker still lacks the Keccak-256 preimage.
// Every spend replaces the registered hash with a fresh commitment.
// The current secret is a witness for this transition only. It is not stored.
// The next commitment is inside the signed intent, so the holder authorizes it.
// This is not Pretzel and not a coefficient subset.
// The ledger changes only after both asserts pass.

witness pqSecret(): Bytes<32>;
witness zeroPk(): Curve25519Point;

export ledger ready: Boolean;
export ledger keyHash: Bytes<32>;
export ledger edPk: Curve25519Point;
export ledger nonce: Bytes<32>;
export ledger stateHash: Bytes<32>;
export ledger balance: Uint<64>;
export ledger owner: Bytes<32>;
export ledger nfts: Map<Bytes<32>, Bytes<32>>;
export ledger lots: Map<Bytes<32>, Uint<64>>;
export ledger records: Map<Bytes<32>, Bytes<32>>;

constructor() {
  ready = disclose(false);
  keyHash = disclose(pad(32, ""));
  edPk = disclose(zeroPk());
  nonce = disclose(pad(32, ""));
  stateHash = disclose(pad(32, ""));
  balance = 0;
  owner = disclose(pad(32, ""));
}

export pure circuit keyOf(secret: Bytes<32>): Bytes<32> {
  return keccak256<Vector<2, Bytes<32>>>([pad(32, "qvitrn-hybrid-key"), secret]);
}

export pure circuit registerMessage(keyHashIn: Bytes<32>): Bytes<32> {
  return keccak256<Vector<2, Bytes<32>>>([pad(32, "qvitrn-hybrid-reg"), keyHashIn]);
}

export pure circuit wordOf(value: Uint<64>): Bytes<32> {
  return keccak256<Uint<64>>(value);
}

export pure circuit intentOf(
  chain: Bytes<32>,
  contractId: Bytes<32>,
  asset: Bytes<32>,
  tokenId: Bytes<32>,
  previous: Bytes<32>,
  recipient: Bytes<32>,
  data: Bytes<32>,
  op: Bytes<32>,
  amount: Bytes<32>,
  nonceWord: Bytes<32>,
  nextKey: Bytes<32>
): Bytes<32> {
  return keccak256<Vector<12, Bytes<32>>>([
    pad(32, "qvitrn-hybrid-1"),
    chain,
    contractId,
    asset,
    tokenId,
    previous,
    recipient,
    data,
    op,
    amount,
    nonceWord,
    nextKey
  ]);
}

export circuit register(keyHashIn: Bytes<32>, sig: Ed25519Signature, pk: Curve25519Point): [] {
  assert(!ready, "already registered");
  assert(keyHashIn != pad(32, ""), "empty key");
  assert(ed25519Verify<32>(registerMessage(keyHashIn), sig, pk), "Ed25519 rejected");
  ready = disclose(true);
  keyHash = disclose(keyHashIn);
  edPk = disclose(pk);
  nonce = disclose(pad(32, "nonce-0"));
  stateHash = disclose(pad(32, "state-0"));
  balance = 0;
  owner = disclose(pad(32, ""));
}

export circuit spend(
  chain: Bytes<32>,
  contractId: Bytes<32>,
  asset: Bytes<32>,
  tokenId: Bytes<32>,
  recipient: Bytes<32>,
  data: Bytes<32>,
  op: Bytes<32>,
  amount: Uint<64>,
  nextKey: Bytes<32>,
  sig: Ed25519Signature,
  pk: Curve25519Point
): [] {
  assert(ready, "not registered");
  const chainPublic = disclose(chain);
  const contractPublic = disclose(contractId);
  const assetPublic = disclose(asset);
  const tokenPublic = disclose(tokenId);
  const recipientPublic = disclose(recipient);
  const dataPublic = disclose(data);
  const opPublic = disclose(op);
  const amountPublic = disclose(amount);
  const nextKeyPublic = disclose(nextKey);
  assert(pk == edPk, "ed key");
  const secret = pqSecret();
  assert(keyOf(secret) == keyHash, "pq rejected");
  const nonceNow = nonce;
  const previous = stateHash;
  const intent = intentOf(
    chainPublic,
    contractPublic,
    assetPublic,
    tokenPublic,
    previous,
    recipientPublic,
    dataPublic,
    opPublic,
    wordOf(amountPublic),
    nonceNow,
    nextKeyPublic
  );
  assert(ed25519Verify<32>(intent, sig, pk), "Ed25519 rejected");
  assert(nextKeyPublic != pad(32, ""), "next key");
  assert(nextKeyPublic != keyHash, "reused key");
  const issue = pad(32, "issue");
  const transfer = pad(32, "transfer");
  const nft = pad(32, "nft");
  const record = pad(32, "data");
  const semi = pad(32, "sft");
  assert(opPublic == issue || opPublic == transfer || opPublic == nft || opPublic == record || opPublic == semi, "op");
  if (opPublic == issue) {
    balance = disclose((balance + amountPublic) as Uint<64>);
  }
  if (opPublic == transfer) {
    assert(amountPublic <= balance, "balance");
    balance = disclose((balance - amountPublic) as Uint<64>);
    owner = disclose(recipientPublic);
  }
  if (opPublic == nft) {
    assert(tokenPublic != pad(32, ""), "token");
    nfts.insert(tokenPublic, recipientPublic);
  }
  if (opPublic == record) {
    assert(tokenPublic != pad(32, ""), "token");
    assert(dataPublic != pad(32, ""), "data");
    records.insert(tokenPublic, dataPublic);
  }
  if (opPublic == semi) {
    assert(tokenPublic != pad(32, ""), "token");
    const held = lots.member(tokenPublic) ? lots.lookup(tokenPublic) : 0;
    if (recipientPublic == pad(32, "")) {
      lots.insert(tokenPublic, disclose((held + amountPublic) as Uint<64>));
    } else {
      assert(amountPublic <= held, "lot");
      lots.insert(tokenPublic, disclose((held - amountPublic) as Uint<64>));
      owner = disclose(recipientPublic);
    }
  }
  nonce = disclose(intent);
  stateHash = disclose(intent);
  keyHash = disclose(nextKeyPublic);
}
```
