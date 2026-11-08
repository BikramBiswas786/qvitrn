import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/attest")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        let body: Record<string, unknown>;
        try {
          body = (await request.json()) as Record<string, unknown>;
        } catch {
          return Response.json({ ok: false, detail: "JSON body required." }, { status: 400 });
        }
        const op = body.op;
        if (op === "fetch") {
          const { fetchForeignHeader } = await import("@/lib/qvitrn/bridge-attest.server");
          const chain = String(body.chain ?? "ethereum-sepolia");
          if (chain !== "ethereum-sepolia" && chain !== "bitcoin-testnet") {
            return Response.json({ ok: false, detail: "Unsupported chain." }, { status: 400 });
          }
          const result = await fetchForeignHeader(chain);
          return Response.json(result, { status: result.ok ? 200 : 400 });
        }
        if (op === "anchor") {
          const { validateBridgePayload } = await import("@/lib/qvitrn/bridge-attest");
          const { anchorBridgeAttest } = await import("@/lib/qvitrn/bridge-attest.server");
          const payloadCheck = validateBridgePayload({
            chain: String(body.chain ?? ""),
            height: Number(body.height),
            blockHash: String(body.blockHash ?? ""),
            observedAt: String(body.observedAt ?? ""),
            source: String(body.source ?? ""),
          });
          if (!payloadCheck.ok) return Response.json(payloadCheck, { status: 400 });
          const result = await anchorBridgeAttest({
            payload: payloadCheck.payload,
            signatureHex: String(body.signatureHex ?? ""),
            pkHex: String(body.pkHex ?? ""),
            threshold: body.threshold === true,
            t: body.t !== undefined ? Number(body.t) : undefined,
            n: body.n !== undefined ? Number(body.n) : undefined,
            active: Array.isArray(body.active) ? body.active.map(Number) : undefined,
            roundsRoot: typeof body.roundsRoot === "string" ? body.roundsRoot : undefined,
            label: typeof body.label === "string" ? body.label : "desk-held test key",
          });
          return Response.json(result, { status: result.ok ? 200 : 400 });
        }
        if (op === "verify") {
          const { readBridgeAttest } = await import("@/lib/qvitrn/bridge-attest.server");
          if (typeof body.sequence !== "string") {
            return Response.json({ ok: false, detail: "Need sequence." }, { status: 400 });
          }
          const result = await readBridgeAttest(body.sequence);
          return Response.json(result, { status: result.ok ? 200 : 400 });
        }
        return Response.json({ ok: false, detail: "op is fetch, anchor, or verify." }, { status: 400 });
      },
    },
  },
});
