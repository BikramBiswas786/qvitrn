# Bridge / light-client PQ attestation desk

Schema `q-vitrn/bridge-attest@1`. Page `/attest`, API `POST /api/attest`.

Fetches a foreign finalized header (Ethereum Sepolia or Bitcoin testnet), threshold-ML-DSA-65 signs the canonical attestation, anchors on HCS topic `0.0.11345042`.

Desk-held test keys only. Not a consensus light client — HCS is the public log.

```bash
node scripts/bridge-attest-demo.mjs
node scripts/verify.mjs attest <sequence>
```
