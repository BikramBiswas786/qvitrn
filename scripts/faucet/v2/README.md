# PQFaucet2 scripts (testnet)

Run from a box that holds the keys **outside the repo** (`/workspace/secrets/…`, mode 0600). No key is in this directory.

| Script | What it does |
|---|---|
| `compile2.mjs` | solc 0.8.28 with viaIR → `PQFaucet2.json` (abi + bytecode) |
| `deploy2.mjs` | deploys PQFaucet2 0.0.11383404 (operator desk, guardians operator + 0.0.11353312 + 0.0.11353344, 2 of 3) and associates QVUSD |
| `backup-desk.mjs` | creates the backup desk account 0.0.11383399 (paid by owner test wallet 0.0.11353344); its key stays in the secrets file and in the Vercel env `HEDERA_BACKUP_DESK_KEY` |
| `migrate2.mjs` | pauses v1 (0.0.11353312), withdraws all of v1 into v2 with two owner guardians (no operator), adds the backup desk with `setDesk` (2 of 3, owner guardians) |
| `revoke-drill.mjs` | dry-runs the second approval of the stray v1 approval (reverts) and runs approve → revoke → approve → revoke on v2 |

Logs: `docs/qvitrn/faucet-v2/`.
