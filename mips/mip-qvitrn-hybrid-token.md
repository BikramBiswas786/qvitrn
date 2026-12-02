# Q-VITRN hybrid token profile

Status: evidence, not a mainnet standard.

## What Compact enforces

One `spend` transition requires both of these before it changes state:

1. The witness is the Keccak-256 preimage of the registered key.
2. Ed25519 verifies the same intent.

The intent binds the chain, contract, asset, token id, previous state, recipient, data commitment, operation, amount, nonce, and the next key hash.

Operations:

| Operation | State |
|---|---|
| `issue`, `transfer` | One fungible balance. A transfer above the balance is refused. |
| `nft` | Holder of that token id. |
| `sft` | Quantity of that lot. A short lot is refused. |
| `data` | Data commitment for that token id. |

An empty next key leaves the Keccak commitment. Any other next key replaces it in the same transition. The Ed25519 signature covers that next key. The preimage is a witness. A proof server sees it, so a holder who used a remote server rotates.

## What was run

Compact 0.36.1 compiled `spend`. The circuit is k=17. The prover key is 276,844,244 bytes. The verifier key is 3,225 bytes. The circuit is 480 instructions.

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

That proof was built against the local dummy contract address. It was not submitted to Preview, Preprod, or mainnet. A node will not apply it as a hybrid spend until a deploy, register, and spend are proved against the real address.

This profile does not verify Pretzel. It does not verify ML-DSA-65. Keccak-256 preimage resistance is the post-quantum assumption. Ed25519 is classical. Both are required.

## Not claimed

This is not a Midnight mainnet token standard. It is not chain-enforced until a node verifies a proof of a deployed contract and applies the state. The proof above is a real proof of the local circuit. It is not a ledger update.
