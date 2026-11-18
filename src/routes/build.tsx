import { createFileRoute, Link } from "@tanstack/react-router";
import { MidnightRoute } from "@/components/qvitrn/midnight-route";
import { MAX_JOB_GROSS } from "@/lib/qvitrn/job";
import { TOKEN_ID, TOPIC_ID } from "@/lib/qvitrn/constants";

export const Route = createFileRoute("/build")({ component: function MidnightGated() {
    return <MidnightRoute kind="build"><Build /></MidnightRoute>;
  } });

const sample = `{
  "jsonrpc": "2.0",
  "id": 1,
  "method": "tools/call",
  "params": {
    "name": "submit_job",
    "arguments": {
      "job": {
        "schema": "q-vitrn/job@1",
        "tool": "agent_step",
        "payeeAccountId": "0.0.10729772",
        "computeUnits": 1,
        "rateMicroUsd": 10000,
        "purpose": "your transcript, named",
        "nonce": "agent0001",
        "payloadSha384": "<sha384 hex of the bytes you keep>"
      },
      "publicKeyHex": "<1952-byte ML-DSA-65 key, hex>",
      "signatureHex": "<3309-byte signature, hex>"
    }
  }
}`;

function Build() {
  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col gap-6 px-4 py-10 sm:px-8">
      <Link to="/" className="font-mono text-xs tracking-[0.18em] text-muted uppercase">
        Back to the desk
      </Link>
      <h1 className="font-serif text-4xl">For a caller</h1>
      <p className="text-base leading-relaxed text-muted">
        Hedera’s account keys are Ed25519 and ECDSA. A native post-quantum account key is on the foundation’s own
        timeline for 2027, aimed first at FN-DSA. Until that key type exists, an ML-DSA-65 identity cannot authorize a
        transaction by itself. This endpoint checks that signature, then the operator key submits a small commitment.
      </p>
      <p className="text-sm leading-relaxed text-muted">
        One consensus chunk is 1,024 bytes. An ML-DSA-65 signature is 3,309. Chunking can carry the bytes, up to the
        default of 20 chunks. This service still does not write them. You keep the signature. The topic stores
        SHA-384 commitments. Topic {TOPIC_ID}. Token {TOKEN_ID}, zero decimals, one token is one micro-USD. The open
        call rejects a gross above {MAX_JOB_GROSS}.
      </p>
      <p className="text-sm leading-relaxed text-muted">
        POST JSON-RPC to <span className="font-mono">/api/mcp</span>. Methods: initialize, tools/list, tools/call.
        Tools: record_job, verify_job, get_job, quote, submit_job. Payees that are already associated: 0.0.10729772, 0.0.10728892, 0.0.10721162,
        0.0.10012977. A prepared packet is not a receipt.
      </p>
      <pre className="ruled overflow-auto bg-paper p-4 font-mono text-xs leading-relaxed">{sample}</pre>
      <p className="text-sm leading-relaxed text-muted">
        This does not run a quantum processor, does not verify a quantum device, and does not produce daily revenue.
        The fee on a job is 150 basis points of an integer you set, floored, and only if the receipt says SUCCESS.
        This is a testnet call.
      </p>
      <p className="font-mono text-xs">
        <a className="underline decoration-line underline-offset-4" href="https://hedera.com/blog/post-quantum-cryptography-and-blockchain/">
          Hedera, post-quantum cryptography, April 2026
        </a>
      </p>
    </main>
  );
}
