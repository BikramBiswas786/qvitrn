import { createFileRoute } from "@tanstack/react-router";
import { indexerBlock } from "@/seats/midnight/lib/preview-transfer.server";
import { COMMITMENT } from "@/seats/midnight/lib/commitment.mjs";

export const Route = createFileRoute("/api/midnight-status")({
  server: {
    handlers: {
      GET: async () => {
        const health = await indexerBlock();
        return new Response(
          JSON.stringify({
            ok: health.ok,
            height: health.height ?? null,
            caughtUp: health.ok,
            detail: health.ok ? `Indexer at block ${health.height}.` : health.detail,
            legacyAddress: COMMITMENT.address,
            legacyLabel: "legacy build, source match unproven",
          }),
          { headers: { "content-type": "application/json", "cache-control": "no-store" } },
        );
      },
    },
  },
});
