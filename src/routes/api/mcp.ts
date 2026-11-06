import { createFileRoute } from "@tanstack/react-router";
import { MAX_JOB_GROSS } from "@/lib/qvitrn/job";
import { quoteRoyalty } from "@/lib/qvitrn/royalty";

export const Route = createFileRoute("/api/mcp")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        let body: unknown;
        try {
          body = await request.json();
        } catch {
          return rpcError(null, -32700, "Parse error.");
        }
        if (!body || typeof body !== "object") return rpcError(null, -32600, "Invalid request.");
        const msg = body as { jsonrpc?: string; id?: string | number; method?: string; params?: unknown };
        if (msg.jsonrpc !== "2.0" || (typeof msg.id !== "string" && typeof msg.id !== "number") || typeof msg.method !== "string") {
          return rpcError(msg.id ?? null, -32600, "Invalid request.");
        }
        if (msg.method === "initialize") {
          return rpcResult(msg.id, {
            protocolVersion: "2025-11-25",
            capabilities: { tools: { listChanged: false } },
            serverInfo: { name: "q-vitrn", version: "1" },
            instructions:
              "Testnet. Verifies an ML-DSA-65 signature, anchors a SHA-384 commitment, then settles integer micro-USD. The signature stays off the topic. A native Hedera account key is not ML-DSA. Gross cap is 1000000 micro-USD.",
          });
        }
        if (msg.method === "tools/list") {
          return rpcResult(msg.id, { tools: TOOLS });
        }
        if (msg.method === "tools/call") {
          const params = (msg.params ?? {}) as { name?: string; arguments?: Record<string, unknown> };
          const args = params.arguments ?? {};
          if (params.name === "quote") {
            const quoted = quoteRoyalty(args.computeUnits as number, args.rateMicroUsd as number);
            if (!quoted.ok) return toolError(msg.id, quoted.detail);
            return toolText(msg.id, quoted);
          }
          if (params.name === "submit_job") {
            const { submitJob } = await import("@/lib/qvitrn/ledger.server");
            const result = await submitJob({
              job: args.job,
              publicKeyHex: String(args.publicKeyHex ?? ""),
              signatureHex: String(args.signatureHex ?? ""),
            });
            if (result.status === "rejected" || result.status === "submit_failed") {
              return toolError(msg.id, result.detail);
            }
            return toolText(msg.id, result);
          }
          return rpcError(msg.id, -32602, "Unknown tool.");
        }
        if (msg.method === "notifications/initialized") {
          return new Response(null, { status: 202 });
        }
        return rpcError(msg.id, -32601, "Method not found.");
      },
    },
  },
});

const TOOLS = [
  {
    name: "quote",
    description: `Integer micro-USD quote. Fee is floor(gross * 150 / 10000). Jobs above ${MAX_JOB_GROSS} are rejected.`,
    inputSchema: {
      type: "object" as const,
      properties: {
        computeUnits: { type: "integer" },
        rateMicroUsd: { type: "integer" },
      },
      required: ["computeUnits", "rateMicroUsd"],
    },
  },
  {
    name: "submit_job",
    description:
      "Verify an ML-DSA-65 signature over q-vitrn/job@1, anchor the commitments on Hedera testnet topic 0.0.11345042, then mint and transfer QVUSD 0.0.11345194. The raw signature is not written to the topic.",
    inputSchema: {
      type: "object" as const,
      properties: {
        job: { type: "object" },
        publicKeyHex: { type: "string" },
        signatureHex: { type: "string" },
      },
      required: ["job", "publicKeyHex", "signatureHex"],
    },
  },
];

function rpcResult(id: string | number, result: unknown): Response {
  return Response.json({ jsonrpc: "2.0", id, result });
}

function rpcError(id: string | number | null, code: number, message: string): Response {
  return Response.json({ jsonrpc: "2.0", id, error: { code, message } });
}

function toolText(id: string | number, value: unknown): Response {
  return rpcResult(id, {
    content: [{ type: "text", text: JSON.stringify(value) }],
    isError: false,
  });
}

function toolError(id: string | number, detail: string): Response {
  return rpcResult(id, {
    content: [{ type: "text", text: detail }],
    isError: true,
  });
}
