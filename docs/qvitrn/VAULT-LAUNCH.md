# Vault launch checklist

Branch `vault-rc`. Not production. Do not merge or deploy from this note alone.

## Verdicts

| Gate | Verdict |
| --- | --- |
| Preview / testnet beta | Not ready to invite the public. Offline restore under network isolation passed for a synthetic file. Boundary sizes are tested in code. Local IPFS was exercised only with a mock and a missing node. No visitor-signed store has been submitted. No independent review. |
| Production launch | Blocked. |
| Thousands of users | Not claimed. No capacity measurement was run. |
| Quantum-safe for years | Not claimed. |

## What the code does

| Claim | Evidence |
| --- | --- |
| A `.qvault` at or under 8 MB opens with `vault-keys.json` and fails closed on a wrong key or a changed package | `node --test scripts/vault-open.test.mjs` |
| The opener does not call the network | The script has no `fetch`. The test checks that. The extracted bundle restored a synthetic file under `unshare -n` (no network). Wrong key wrote nothing. |
| Over 8 MB is a fingerprint, not a recoverable package | `node --test scripts/vault-boundary.test.mjs`. Exact sizes: 8 MB−1 and 8 MB seal and open; 8 MB+1 and 64 MB are fingerprint; over 64 MB is nothing. Opening a sealed fingerprint yields the manifest, not the file. |
| Midnight store is signed and paid by the operator desk | `src/lib/midnight/desk-client.ts` and `desk-http.mjs`. No transaction was sent for this checklist. |
| A local IPFS pin is one node on `127.0.0.1:5001` | No node answered on port 5001 in this environment. A mock local add accepted the package and rejected the key. A pin is not a backup. |
| Independent cryptography review | Not done. Required before any production claim. |

## Crypto boundary (not a certification)

`sealVault` wraps an AES-256-GCM key with ML-KEM-768 and X25519. The AES key is SHA-256 of both shared secrets. ML-DSA-65 and SLH-DSA-SHA2-128s sign the package fields, including the ciphertext hash. `openVault` checks those signatures and hashes before returning bytes. AES-GCM failure returns an error and no plaintext. This describes the code path. It does not prove the composition is free of design mistakes.

## Capacity

Not measured. Browser encryption is local. Store is one operator-paid Preview deployment per press. A second press is a separate button, "Pay for another seal", so a retry is not silent. Do not load-test public Preview. A "thousands of users" claim needs a dedicated environment, a measured failure rate, and a cost model. Those do not exist yet.

## Blocked on a person

- Independent review of the vault format, the client, and any contract used for the hash.
- Human approval before any Preview transaction, deploy, or merge to main.
