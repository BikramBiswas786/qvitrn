# contracts

Solidity files in this folder are the older Q-VITRN contracts. They are not Midnight.

Compact sources that have actually been compiled with toolchain 0.36.1 live in `public/papers/` and are checked by `scripts/verify-build.mjs`. The only recorded Preview deployment from that build is the epoch-statement cell in `public/papers/compact-build.json` (`epochStatementCell`). `seal-allow-v2.compact` in this folder is explicitly not compiled and not deployed.

There is no compiled NFT marketplace contract and no marketplace contract address. A sketch added on 2026-11-30 was removed because it had not been compiled, had not been deployed, and was not what the app calls.

The live Data NFT chain write is `previewDeployDataCell` in `src/lib/midnight/preview-transfer.server.ts`. The server desk wallet deploys one contract cell per chunk (3 to 28000 bytes). The browser seals the file. The opening key is not in that payload.
