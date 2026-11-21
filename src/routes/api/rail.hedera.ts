import { createFileRoute } from "@tanstack/react-router";

export const config = { maxDuration: 300 };

export const Route = createFileRoute("/api/rail/hedera")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { handleHederaRail } = await import("@/lib/actionguard/seats/hedera/http.server");
        return handleHederaRail(request);
      },
    },
  },
});
