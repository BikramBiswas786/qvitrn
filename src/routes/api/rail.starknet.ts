import { createFileRoute } from "@tanstack/react-router";

export const config = { maxDuration: 300 };

export const Route = createFileRoute("/api/rail/starknet")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { handleStarknetRail } = await import("@/lib/actionguard/seats/starknet/http.server");
        return handleStarknetRail(request);
      },
    },
  },
});
