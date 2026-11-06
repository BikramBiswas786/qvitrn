# Q-VITRN schema

Hedera Consensus Service accepts 1024 bytes in one chunk. An ML-DSA-65 signature is 3309 bytes and a public key is 1952 bytes. Neither goes in the topic message. The topic stores SHA-384 commitments. SHA-384 is not information-theoretic security.

## `q-vitrn/intent@1`

Signed bytes are UTF-8 JSON, keys in this order, no extra whitespace:

`schema`, `sector`, `tool`, `payeeAccountId`, `computeUnits`, `rateMicroUsd`, `purpose`, `nonce`, `circuit`, `outcome`.

`circuit` is `bell`, `deutsch`, `ghz`, or `maxcut`. `outcome` is the comma-separated probability tape in parts per million. The server runs the same gates and rejects the anchor if the tape differs. The ceiling is three qubits.

## `q-vitrn/job@1`

A caller-supplied payload. Signed bytes, same rules, keys:

`schema`, `tool`, `payeeAccountId`, `computeUnits`, `rateMicroUsd`, `purpose`, `nonce`, `payloadSha384`.

`payloadSha384` is the lowercase SHA-384 of the bytes the caller keeps. The open endpoint rejects a gross above 1000000 micro-USD and a payee that is not associated.

## Anchor `q-vitrn/anchor@1`

Compact JSON. Key order:

`v`, `alg`, `intent`, `sig`, `pk`, `k`, `n`, `gross`, `fee`, `net`, `payee`, `tool`, `circ`.

A job also appends `payload`, the same SHA-384 hex. `sig` is the hash of the signature document, not the signature. `fee` is `floor(gross * 150 / 10000)`. `fee + net` must equal `gross`. UTF-8 length must be at most 1024.

## Settlement

QVUSD decimals are 0. One token is one micro-USD. Mint and transfer run only after the topic receipt status is SUCCESS.
