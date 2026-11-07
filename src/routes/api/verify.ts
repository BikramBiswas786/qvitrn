import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/verify")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const sequence = new URL(request.url).searchParams.get("sequence") ?? "";
        if (!/^[1-9][0-9]{0,9}$/.test(sequence)) {
          return Response.json({ ok: false, detail: "Pass ?sequence= a topic number." }, { status: 400 });
        }
        const { readVerified } = await import("@/lib/qvitrn/ledger.server");
        const result = await readVerified(sequence);
        return Response.json(result, { status: result.ok ? 200 : 404 });
      },
      POST: async ({ request }) => {
        let body: { sequence?: unknown; leaf?: unknown; proof?: unknown };
        try {
          body = (await request.json()) as { sequence?: unknown; leaf?: unknown; proof?: unknown };
        } catch {
          return Response.json({ ok: false, detail: "JSON body required." }, { status: 400 });
        }
        if (typeof body.sequence !== "string" || typeof body.leaf !== "string" || !Array.isArray(body.proof)) {
          return Response.json({ ok: false, detail: "Need sequence, leaf, and proof." }, { status: 400 });
        }
        const proof = body.proof.filter((item): item is string => typeof item === "string");
        if (proof.length !== body.proof.length) {
          return Response.json({ ok: false, detail: "Proof entries must be strings." }, { status: 400 });
        }
        const { verifyRollup } = await import("@/lib/qvitrn/ledger.server");
        const result = await verifyRollup({ sequence: body.sequence, leaf: body.leaf, proof });
        return Response.json(result, { status: result.ok ? 200 : 400 });
      },
    },
  },
});
