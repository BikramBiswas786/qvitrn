import { createFileRoute } from "@tanstack/react-router";

export const config = { maxDuration: 300 };

export const Route = createFileRoute("/api/rail/midnight")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { handleMidnightRail } = await import("@/lib/actionguard/seats/midnight/http.server");
        return handleMidnightRail(request);
      },
    },
  },
});
