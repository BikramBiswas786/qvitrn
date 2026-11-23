# Threat model — Vault and Recovery Lab

This describes the current downloadable Vault and the synthetic Recovery Lab. It does not describe an on-chain file store. That product is a design proposal only.

## What the design aims to do

- A file of up to 8 MiB is encrypted in the browser into a `.qvault`. The user downloads the package and a separate key file.
- Opening needs both files and a compatible opener. The website is not required if the opener was saved.
- Midnight, if a store is recorded, gets a statement digest. It does not get the file or the key.
- The Recovery Lab rehearses a synthetic lost-key flow. It does not open a `.qvault` and does not recover a wallet phrase.

## What it does not defend against

| Threat | What happens |
| --- | --- |
| Collect now, decrypt later | Ciphertext can be copied. Future cryptanalysis of a used algorithm is not ruled out. No year count is promised. |
| Stolen key file | Anyone with the package and `vault-keys.json` can open it. |
| Lost key or lost package | The file cannot be restored from Midnight or from the site. |
| Malicious extension or XSS | A compromised browser can read the file while it is open, or steal the key. |
| Compromised site or build | A bad update can change the opener. Check the published opener hash. |
| Guardian collusion | A rehearsal threshold can be met by the required shares. That is the design of a threshold, not a bug. |
| Unavailable desk | Local seal, open, and the Recovery Lab self-test still run. A chain record does not. |
| Chain immutability | A recorded digest stays. It cannot be deleted, and it is not the file. |
| User error | Pasting a phrase is refused. Losing the two files is not recoverable. |

## Residual

A classical chain payer and the HTTPS site path remain. Transaction authorization is not post-quantum. The product is experimental and unaudited.
