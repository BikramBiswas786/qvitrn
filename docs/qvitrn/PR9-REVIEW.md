# PR #9 review note

Branch `vault-rc-anchor`. Head at the start of this note: `b8ca33b`. Base: `761121f`. Not merged. Not deployed.

## Reproduced tests

Command: `node --test src/lib/midnight/anchor-status.test.mjs src/lib/midnight/desk-seal.test.mjs`

Environment: Node v22.23.3, Linux x86_64. No lockfile change in this branch.

Result at `b8ca33b`: 13 passed, 0 failed, 0 skipped.

## Idempotency

A press generates a 16-byte hex nonce and shows the statement before the request is sent. The desk records that nonce. A second call with the same nonce returns the stored receipt if one exists, or a 409 with `unresolved: true` if none does. It does not submit again. The nonce is not scoped to a user account. It is a random request id for that press.

## Mocked cases

Labeled mocked in `anchor-status.test.mjs`: timeout before submit, timeout after submit, duplicate click with a stored receipt, indexer lag, desk/indexer disagreement. No Preview write.

## Stuck click

No request id was saved. It was not matched to `940af70e…` at block 240576. Outcome remains unknown. It was not sent again.

## What this PR is not

It is not the Data NFT product. It does not store a file on Midnight. It is not a launch approval.

## Added in the follow-up commit

- Timeout before submit is labeled failed-before-submit. Timeout after submit stays outcome-unknown.
- Local Data NFT chunk protocol and tests. Not a chain write.
- Recovery Lab runner: 45 passed, 0 failed, network false, on `b8ca33b`. Artifact `docs/qvitrn/runs/recovery-lab-b8ca33b.json`. Not an audit. Not separate devices.
- Seal versus Vault copy on the products page. Vault restore note corrected to `/midnight/vault`.
- Crypto inventory, threat model, Data NFT design, and Recovery Lab design. Design only where noted.
