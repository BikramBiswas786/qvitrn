# Q-VITRN

Hedera testnet desk. An ML-DSA-65 signature is 3,309 bytes. One consensus chunk is 1,024. The server verifies the signature, then writes a SHA-384 commitment to topic `0.0.11345042`. The signature stays off the topic.

QVUSD is token `0.0.11345194`, decimals 0. One token is one micro-USD. After a consensus receipt says SUCCESS, the operator mints the gross and transfers the net. The fee is `floor(gross * 150 / 10000)` and stays on the treasury.

A caller can submit their own payload with `POST /api/mcp` (`tools/list`, `quote`, `submit_job`). The open call rejects a gross above 1,000,000 micro-USD and only pays associated desks.

## What is already on testnet

| | |
| --- | --- |
| Operator | `0.0.10015230` |
| Topic | [`0.0.11345042`](https://hashscan.io/testnet/topic/0.0.11345042) |
| Token | [`0.0.11345194`](https://hashscan.io/testnet/token/0.0.11345194) |
| Job anchor | sequence 5, [`0.0.10015230@1793998885.107250967`](https://hashscan.io/testnet/transaction/0.0.10015230-1793998885-107250967) |

Prepared is not a receipt. SHA-384 is not information-theoretic security. This is not a quantum processor.

## Ten stages

The module is [src/lib/qvitrn/stages.ts](src/lib/qvitrn/stages.ts). The limits are in [docs/qvitrn/STAGES.md](docs/qvitrn/STAGES.md). The page is `/stages`. A stage that needs a quantum device, homomorphic encryption, or an on-chain slashing contract is marked refused. It is not implemented. Stage 6 is a commit-reveal uniform-price batch auction (`docs/qvitrn/AUCTION.md`); it does not claim ciphertext comparison.

## Run

```bash
npm install
export HEDERA_OPERATOR_ID=0.0.10015230
export HEDERA_OPERATOR_KEY=   # server only, never commit this
export HEDERA_NETWORK=testnet
npm run dev
```

The contract is in [docs/qvitrn/SCHEMA.md](docs/qvitrn/SCHEMA.md).
