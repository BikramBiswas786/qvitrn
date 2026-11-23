# Recovery Lab — vault-key rehearsal design (not shipped)

The live lab stays a synthetic rehearsal. This note proposes a later, reviewed way to rehearse recovery of a **Vault decryption key for a synthetic `.qvault`**. It is not wallet-seed recovery and it is not implemented for real keys.

## Questions the design must answer before any code for real keys

- Who may collude. A threshold of guardians can rebuild the synthetic key. Below the threshold, they cannot.
- A compromised guardian. Their share alone must not open the key. Revocation and a new epoch must make old shares fail for the new epoch. Old copied material may still open the old epoch. That limit stays documented.
- A lost guardian. The remaining threshold must still open. One share must not.
- Claimant authorization. The owner signs a release. A wrong claimant or a missing authorization fails.
- Key rotation. A new epoch wraps a new key. Old releases fail after reshare.
- Reconstruction. The secret is rebuilt only in the claimant's process from the required shares. It is not sent to the website, written to a URL, or put on chain.
- Review. An independent cryptography reviewer assesses this before any real user key is used.

## What the live lab already is

A same-process self-test. `node scripts/recovery-lab-run.mjs` writes a dated result. It is not an audit and it is not proof of separate devices. A same-tab or same-machine profile run must not be reported as independent people.
