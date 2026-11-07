import { createFileRoute } from "@tanstack/react-router";
import { createAuctionEngine } from "@/lib/qvitrn/auction";
import type { CommitRequest, RevealRequest } from "@/lib/qvitrn/auction";

/**
 * Stage 6 commit-reveal uniform-price batch auction.
 *
 * POST body.op:
 *   open | commit | reveal | settle | status
 *
 * GET ?height=N → batch status
 *
 * privacyModel is always "commit-reveal". ciphertextComparison is always false.
 * Settle builds Stage 7 forfeiture plans for non-revealers; it does not submit
 * Hedera transactions and never reads HEDERA_OPERATOR_KEY.
 */
export const Route = createFileRoute("/api/auction")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const heightRaw = url.searchParams.get("height");
        if (heightRaw === null) {
          return json({ ok: false, detail: "Query height is required." }, 400);
        }
        const height = Number(heightRaw);
        if (!Number.isInteger(height)) {
          return json({ ok: false, detail: "height must be an integer." }, 400);
        }
        const engine = createAuctionEngine();
        const result = await engine.status(height);
        if (!result.ok) return json(result, 404);
        return json({ ok: true, ...result.value, privacyModel: "commit-reveal", ciphertextComparison: false });
      },
      POST: async ({ request }) => {
        let body: unknown;
        try {
          body = await request.json();
        } catch {
          return json({ ok: false, detail: "Parse error." }, 400);
        }
        if (!body || typeof body !== "object") {
          return json({ ok: false, detail: "Invalid request." }, 400);
        }
        const msg = body as Record<string, unknown>;
        const op = String(msg.op ?? "");
        const engine = createAuctionEngine();

        if (op === "open") {
          const height = Number(msg.batchHeight);
          const result = await engine.openBatch(height);
          if (!result.ok) return json(result, 400);
          return json({
            ok: true,
            height: result.value.height,
            phase: result.value.phase,
            privacyModel: result.value.privacyModel,
            ciphertextComparison: false,
          });
        }

        if (op === "commit") {
          const req = msg as unknown as CommitRequest;
          const result = await engine.commit(req);
          if (!result.ok) return json(result, 400);
          return json({ ok: true, ...result.value });
        }

        if (op === "reveal") {
          const req = msg as unknown as RevealRequest;
          const result = await engine.reveal(req);
          if (!result.ok) return json(result, 400);
          return json({ ok: true, batch: result.value });
        }

        if (op === "settle") {
          const height = Number(msg.batchHeight);
          const result = await engine.settle(height);
          if (!result.ok) return json(result, 400);
          return json({ ok: true, batch: result.value });
        }

        if (op === "status") {
          const height = Number(msg.batchHeight);
          const result = await engine.status(height);
          if (!result.ok) return json(result, 404);
          return json({ ok: true, batch: result.value });
        }

        return json(
          {
            ok: false,
            detail: "Unknown op. Use open, commit, reveal, settle, or status.",
            privacyModel: "commit-reveal",
            ciphertextComparison: false,
          },
          400,
        );
      },
    },
  },
});

function json(value: unknown, status = 200): Response {
  return Response.json(value, { status });
}
