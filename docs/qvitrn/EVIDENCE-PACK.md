# Evidence pack — 24 November 2026

Branch `vault-rc-anchor`. This commit is after `6852606`. Not merged. Not deployed. No new Midnight write in this pass.

## Commands run here

- `node --test src/lib/qvitrn/vault-migrate.test.mjs src/lib/midnight/desk-seal.test.mjs` — 15 passed.
- `node --test scripts/vault-noupload.test.mjs` — 1 passed. The store call sends `evidenceDigest` and the label `vault package`. It does not send ciphertext, a key, or the filename.
- `unshare -n node scripts/vault-open.mjs …` — exit 0. Opened 11 bytes with the network namespace disabled.
- `node scripts/continuity-kit.mjs` — folder has `package.qvault`, `open-vault.mjs`, `OPEN.md`. It does not contain `vault-keys.json`.

## Item by item

| Item | Status |
| --- | --- |
| 1–3 Stuck press | No request id was saved. Not matched to `940af70e…`. Outcome unknown. Not resent. |
| 4–6 Button states | Preparing, submitted, confirmed, failed-before-submit, outcome-unknown. 45s timeout. Statement shown first. Receipt shows tx, explorer link, contract and block when the desk returns them, and that the desk pays in test tokens. |
| 7 Failure tests | Local and mocked. No approved Preview smoke write. |
| 8–9 Lab definition | Recovery page says rehearsal, not a `.qvault` opener and not a wallet phrase. Local run does not need the desk. |
| 10 45-case | `node scripts/recovery-lab-run.mjs`. Last artifact: 45 passed, 0 failed, network false, revision `b8ca33b`. Not an audit. |
| 11 Core cases | Those names are in the 45-case list: one-share, pair-1-2, pair-1-3, pair-2-3, substituted-claimant, missing-auth, reshare-old-release-fails, public-pack-has-no-secret. |
| 12 Separate devices | Not done. Same process. Must not be reported as separate people. |
| 13 Limits | Spent log is unsigned and cooperative. A copied old epoch can still open that epoch. See `RECOVERY-LIMITS.md`. |
| 14 Export | The lab page already downloads cards, identity files, and the spent log. Secrets are not put in the chain label. |
| 15–16 Seal vs Vault | Products page names them as different jobs and says what is encrypted, what the chain records, and who pays. |
| 17 Sizes | Encrypted up to 8,388,608 bytes. Fingerprint through 67,108,864. Larger is rejected. `scripts/vault-boundary.test.mjs` passed earlier on this branch. |
| 18 No upload | Source test above. Local IPFS pin, if the user presses it, sends ciphertext to `127.0.0.1:5001` only. That is not the Q-VITRN desk. |
| 19 Offline open | Network disabled. Correct key wrote 11 bytes. Existing suite covers wrong key, truncation, and overwrite. |
| 20 Mobile and desktop | Not run in this environment. |
| 21 Opener | `docs/qvitrn/VAULT-RECOVERY.md`. Losing the package or the key makes recovery impossible. |
| 22 Independent crypto review | Not done. Inventory is a reading of the code, not that review. |
| 23–26 Review | This file is the evidence note. It is not an independent review. |
| 27–28 Inventory and threat model | `CRYPTO-INVENTORY.md`, `THREAT-MODEL.md`. |
| 29–30 Specialist and test vectors | Not done. |
| 31 Classical links | Desk payer and HTTPS. Transaction authorization is not post-quantum. |
| 32 Claim wording | `CLAIMS.md`. |
| 33–34 Digest | Done as far as local tests go. The historical press stays unknown. |
| 35 First user problem | Proposal only: a software team proving a release artifact. No user conversations. |
| 36 Inventory before more algorithms | Written before the rewrap. Rewrap uses the same vault@2 algorithms. |
| 37 Lab tests | 45-case recorded. Separate-device handoff not done. Vault-key recovery is a design, not shipped. |
| 38 Seal, kit, offline | Done in this pass, except mobile and desktop. |
| 39 Independent reviewer | Not done. |
| 40 Beta | Not started. Not authorized. |

## Chain

No write. The earlier transaction `940af70ea9fe696bbe53cd221440f9c8e7e19aace4e800ed76d7edc8056cf258` at block 240576 is a prior test, not this press and not this commit.

## Not claimed

Not launch-ready. Not production. Not a hosted vault. Not safe for a stated number of years. Midnight does not store the file.
