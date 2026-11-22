import { createFileRoute } from "@tanstack/react-router";
import { indexerBlock } from "@/lib/midnight/preview-transfer.server";
import { COMMITMENT, EPOCH_STATEMENT_CELL } from "@/lib/midnight/commitment.mjs";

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
            epochStatementCell: EPOCH_STATEMENT_CELL.address,
            epochStatement: EPOCH_STATEMENT_CELL.statement,
            epochCallTx: EPOCH_STATEMENT_CELL.callTx,
          }),
          { headers: { "content-type": "application/json", "cache-control": "no-store" } },
        );
      },
    },
  },
});
