# Q-VITRN hybrid token profile

Status: evidence, not a mainnet standard.

## What Compact enforces

One `spend` transition requires both of these before it changes state:

1. The witness is the Keccak-256 preimage of the registered key.
2. Ed25519 verifies the same intent.

The intent binds the chain, contract, asset, token id, previous state, recipient, data commitment, operation, amount, nonce, and the next key hash.

Every spend must supply a next key hash. An empty next key is refused. A next key equal to the current commitment is refused. The current Keccak secret is a witness for that one transition and is not written. The next commitment replaces `keyHash` in the same transition, so a later spend cannot reuse the secret that was just opened to the prover.

Ed25519 stays in the circuit. It is not a soft-fail and it is not removed. If Ed25519 is later broken, an attacker who only forges that signature still cannot pass `keyOf(secret) == keyHash`. A holder who still has both keys can spend and rotate.

| Operation | State |
|---|---|
| `issue`, `transfer` | One fungible balance. A transfer above the balance is refused. |
| `nft` | Holder of that token id. |
| `sft` | Quantity of that lot. A short lot is refused. |
| `data` | Data commitment for that token id. |

The Ed25519 signature covers the next key. The preimage is a witness. A proof server sees that witness, which is why the commitment must change in the same transition.

## What was run

Compact 0.36.1 compiled the mandatory-rotation `spend` on 2026-12-02. The verifier key is still 3,225 bytes. `spend` is 491 instructions. The prover key is 276,844,480 bytes. `register` is unchanged at 320 instructions and 276,839,502 bytes.

The measurements below are from the previous circuit (480 instructions, empty next key allowed). They are not a proof of the 491-instruction circuit. `POST /check` and `POST /prove` have not been repeated on it.

Proof server 9.0.2 `POST /check` accepted an issue of 25 against that circuit in 0.010608 seconds. A changed Ed25519 scalar was refused by the circuit with `Ed25519 rejected`.

`POST /prove` on the same proof server returned a `midnight:proof-versioned` proof.

| Measurement | Value |
|---|---|
| Proof bytes | 10,588 |
| SHA-256 | `d3e55109ab00bcf242d2032f0d0dc26527aca340a49c40e264095d96c6485074` |
| Time | 107.546 seconds |
| Peak prover RSS | 3,828,314,112 bytes |
| Machine RAM | 4,121,083,904 bytes, no swap |
| Client RSS during the proof | 5,824,512 bytes |

The client streamed the payload and did not keep the 265 MB prover key. An earlier run kept that body in `curl` and the prover was killed at about 3.44 GiB RSS. Dropping the client's copy is what left enough RAM.

A user with ordinary Keccak-256 and Ed25519 reproduced the intent hash and the key hash. The vectors are in `src/lib/qvitrn/token-standard/user-audit.mjs`.

## What was not run

The 10,588-byte proof was built against a local dummy contract address. It was not submitted to Preview, Preprod, or mainnet, and it is not a proof of the 491-instruction circuit.

Preview accepted a deploy of the mandatory-rotation bytecode.

- Address: `7ee02b4c8dc1cd5df5f29e54e876df88c5be576254bcd865ff49f66ad6c23320`
- Deploy transaction: `004230590333afd62907fda28a8e0890f0cc3a81e0e77ead9bebf81696c7f42654`
- The indexer returns that contract address.

`register` and `spend` were not accepted. The local proof server was killed at about 3.86 GiB RSS while proving `register` on a 4 GiB machine with no swap. The deploy transaction does not execute those two checks.

The earlier address `25fef0599242b650adff4d56f52c02c71a23aad7b3e1128f1d4deba5f01966bc` is the previous circuit, which still allowed an empty next key. It is not this bytecode.

This profile does not verify Pretzel. It does not verify ML-DSA-65. Keccak-256 preimage resistance is the post-quantum assumption. Ed25519 is classical. Both are required. Ed25519 is not removed and there is no mode that skips it.

## Not claimed

This is not a Midnight mainnet token standard. The deploy transaction is real. It is not a hybrid spend. Chain enforcement of the Keccak-256 preimage and the Ed25519 check starts only when a node accepts `register` or `spend`.
