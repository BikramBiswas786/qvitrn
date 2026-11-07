# Q-VITRN schema

Hedera Consensus Service accepts 1024 bytes in one chunk. An ML-DSA-65 signature is 3309 bytes. The public key is 1952 bytes. The secret key is 4032 bytes. The server accepts a public key and a signature. It rejects a secret key. Neither the signature nor the public key goes in the topic message. The topic stores SHA-384 commitments. The raw material is a public Hedera file named by `file` on the anchor. SHA-384 is not information-theoretic security.

## `q-vitrn/intent@1`

Signed bytes are UTF-8 JSON, keys in this order, no extra whitespace:

`schema`, `sector`, `tool`, `payeeAccountId`, `computeUnits`, `rateMicroUsd`, `purpose`, `nonce`, `circuit`, `outcome`.

`circuit` is `bell`, `deutsch`, `ghz`, or `maxcut`. `outcome` is the comma-separated probability tape in parts per million. The server runs the same gates and rejects the anchor if the tape differs. The ceiling is three qubits.

## `q-vitrn/job@1`

A caller-supplied payload. Signed bytes, same rules, keys:

`schema`, `tool`, `payeeAccountId`, `computeUnits`, `rateMicroUsd`, `purpose`, `nonce`, `payloadSha384`.

`payloadSha384` is the lowercase SHA-384 of the bytes the caller keeps. The open endpoint rejects a gross above 1000000 micro-USD. The payee must be on the allowlist. A repeated intent hash is rejected. A signing key that already settled to a different payee in the latest 100 messages is rejected. One key may settle 3 times an hour.

## Anchor `q-vitrn/anchor@1`

Compact JSON. Key order from the encoder, then `file`:

`v`, `alg`, `intent`, `sig`, `pk`, `k`, `n`, `gross`, `fee`, `net`, `payee`, `tool`, `circ`, and `file` when material was stored.

A job also appends `payload`, the same SHA-384 hex. `sig` is the hash of the signature document, not the signature. `fee` is `floor(gross * 150 / 10000)`. `fee + net` must equal `gross`. UTF-8 length must be at most 1024.

`GET /api/verify?sequence=` reads the topic message and, when `file` is set, the file. It checks the ML-DSA-65 signature over the stored message and checks both commitments. Older messages have no file. Those return `verified: null`.

## Material file

`q-vitrn/material@1\n`, then a uint16 message length, then the signed bytes, the 1952-byte public key, and the 3309-byte signature. The file is public. It is not a secret.

## `q-vitrn/attest@1`

Not enforced. One operator cannot be a mesh. The message is `{ "v": "q-vitrn/attest@1", "intent": "<sha384>", "verifier": "0.0.x", "pk": "<pk commitment>", "ok": true }`. `attestGate` counts distinct `verifier` values for one intent. Settlement does not wait for k attestations until more than one verifier exists. The mesh keys would still be classical Ed25519 or ECDSA. That does not make Hedera quantum-proof.

## Settlement

QVUSD decimals are 0. One token is one micro-USD. Mint and transfer run only after the topic receipt status is SUCCESS. The payee must be allowlisted. Default allowlist: `0.0.11132244`, `0.0.10729772`, `0.0.10728892`, `0.0.10721162`, `0.0.10012977`. Override with `HEDERA_PAYEE_ALLOWLIST`.
