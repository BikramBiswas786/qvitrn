# MCP job recorder

JSON-RPC endpoint: `POST /api/mcp`

Protocol: MCP-shaped tools over JSON-RPC 2.0 (`initialize`, `tools/list`, `tools/call`).

## Tools

| Tool | What it does |
|---|---|
| `record_job` | Canonicalizes prompt / model / output (or their SHA-384 hashes) under `q-vitrn/ai-job@1`, builds a `q-vitrn/job@1` receipt (`tool=job_receipt`), signs with a desk ML-DSA-65 key, anchors only the SHA-384 commitments on topic `0.0.11345042`. Returns `sequence` and a verify command. Always labelled **unpaid** until a non-desk key pays. |
| `verify_job` | Re-checks sequence material and whether a 1 QVUSD payment with the job-hash memo is on the mirror. |
| `get_job` | Returns job hash, payload digest, paid flag, and verify command. |
| `quote` | Integer micro-USD quote helper. |
| `submit_job` | Lower-level: verify a caller-supplied ML-DSA-65 job envelope and anchor it. Does **not** mint. Prefer `record_job` for AI receipts. |

## Paid job: Job receipt

Price: **1 QVUSD** (`0.0.11345194`) to operator treasury `0.0.10015230`.

1. Call `record_job` (operator pays the topic fee; the receipt stays unpaid).
2. `POST /api/job` with `{ "op": "prepare", "from": "0.0.11353344", "sequence": "<n>" }` — returns **unsigned** frozen bytes. Memo is the job hash. Operator as sender is refused. Operator is not a signer.
3. Sign the frozen bytes with that account's ECDSA key. MetaMask does not sign them. Paste signed hex.
4. `POST /api/job` with `{ "op": "submit", "transactionHex": "..." }`.
5. Paid only when the mirror shows that transfer from a non-desk key. UI: [/job](https://qvitrn.vercel.app/job).

Desk never stores user private keys. If `QVITRN_DESK_MLDSA_SEED` (32-byte hex) is set, that desk key signs; otherwise an ephemeral desk key is generated for the call.

## Stranger check

```bash
node scripts/verify.mjs job <sequence>
```

## Example client config

Cursor / Claude-style MCP HTTP config:

```json
{
  "mcpServers": {
    "q-vitrn": {
      "url": "https://qvitrn.vercel.app/api/mcp"
    }
  }
}
```

Manual JSON-RPC:

```bash
curl -s https://qvitrn.vercel.app/api/mcp \
  -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}'

curl -s https://qvitrn.vercel.app/api/mcp \
  -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"record_job","arguments":{"prompt":"summarise topic 40","model":"test-model","output":"ok","payerAccountId":"0.0.11353344"}}}'
```

Flags that stay false: `provesHardware`, `qrng`. The stamp route does not mint. No revenue claim is implied by a testnet receipt.
