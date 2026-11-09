import { createFileRoute } from "@tanstack/react-router";
import { MAX_JOB_GROSS } from "@/lib/qvitrn/job";
import { quoteRoyalty } from "@/lib/qvitrn/royalty";
import { JOB_RECEIPT_PRICE_QVUSD, JOB_RECEIPT_TOOL } from "@/lib/qvitrn/job-payload";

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
              "Testnet desk. record_job fingerprints an AI job under q-vitrn/job@1 with ML-DSA-65, anchors only the SHA-384 on topic 0.0.11345042, and labels it unpaid until a non-desk key pays 1 QVUSD. The stamp path does not mint. provesHardware and qrng stay false.",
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
            if (quoted.grossMicroUsd > MAX_JOB_GROSS) {
              return toolError(msg.id, `Gross ${quoted.grossMicroUsd} micro-USD is above the ${MAX_JOB_GROSS} micro-USD cap (1 QVUSD). Refused.`);
            }
            return toolText(msg.id, quoted);
          }
          if (params.name === "submit_job") {
            const { submitJob } = await import("@/lib/qvitrn/ledger.server");
            const result = await submitJob({
              job: args.job,
              publicKeyHex: String(args.publicKeyHex ?? ""),
              signatureHex: String(args.signatureHex ?? ""),
              payerSignatureHex:
                typeof args.payerSignatureHex === "string" ? args.payerSignatureHex : undefined,
            });
            if (result.status === "rejected" || result.status === "submit_failed") {
              return toolError(msg.id, result.detail);
            }
            return toolText(msg.id, result);
          }
          if (params.name === "record_job") {
            const { recordJob } = await import("@/lib/qvitrn/job-record.server");
            const result = await recordJob(args);
            if (!result.ok) return toolError(msg.id, result.detail);
            return toolText(msg.id, result);
          }
          if (params.name === "verify_job") {
            const { verifyJob } = await import("@/lib/qvitrn/job-record.server");
            const result = await verifyJob(String(args.sequence ?? ""));
            if (!result.ok) return toolError(msg.id, result.detail);
            return toolText(msg.id, result);
          }
          if (params.name === "get_job") {
            const { getJob } = await import("@/lib/qvitrn/job-record.server");
            const result = await getJob(String(args.sequence ?? ""));
            if (!result.ok) return toolError(msg.id, result.detail);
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
    name: "record_job",
    description: `Fingerprint an AI job (prompt, model, output or their SHA-384 hashes). Canonical under ${JOB_RECEIPT_TOOL} / q-vitrn/job@1, signed ML-DSA-65 by a desk key, SHA-384 only on the topic. Returns sequence + verify command. Labelled unpaid until a non-desk key pays ${JOB_RECEIPT_PRICE_QVUSD} QVUSD with the job hash as memo via /api/job.`,
    inputSchema: {
      type: "object" as const,
      properties: {
        prompt: { type: "string", description: "Raw prompt text (hashed; not stored on the topic)." },
        model: { type: "string", description: "Model name or id." },
        output: { type: "string", description: "Model output text." },
        promptHash: { type: "string", description: "Optional SHA-384 hex of the prompt." },
        modelHash: { type: "string", description: "Optional SHA-384 hex of the model id." },
        outputHash: { type: "string", description: "Optional SHA-384 hex of the output." },
        payerAccountId: {
          type: "string",
          description: "Optional Hedera account that will pay later (0.0.x). Named on the anchor as payee.",
        },
      },
    },
  },
  {
    name: "verify_job",
    description: "Re-check a recorded job sequence: ML-DSA material vs topic commitments, and whether a non-desk 1 QVUSD payment with the job-hash memo is on the mirror.",
    inputSchema: {
      type: "object" as const,
      properties: {
        sequence: { type: "string", description: "Topic sequence number." },
      },
      required: ["sequence"],
    },
  },
  {
    name: "get_job",
    description: "Fetch a recorded job by sequence: job hash, payload digest, paid flag, and verify command.",
    inputSchema: {
      type: "object" as const,
      properties: {
        sequence: { type: "string", description: "Topic sequence number." },
      },
      required: ["sequence"],
    },
  },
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
      "Verify an ML-DSA-65 signature over q-vitrn/job@1 and anchor the commitments on Hedera testnet topic 0.0.11345042. When grossMicroUsd > 0, pass payerSignatureHex (payee ECDSA personal_sign of q-vitrn/transfer@1). Prefer record_job for unpaid AI job receipts.",
    inputSchema: {
      type: "object" as const,
      properties: {
        job: { type: "object" },
        publicKeyHex: { type: "string" },
        signatureHex: { type: "string" },
        payerSignatureHex: {
          type: "string",
          description:
            "Optional ECDSA personal_sign over q-vitrn/transfer@1 for the payee when grossMicroUsd > 0.",
        },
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
