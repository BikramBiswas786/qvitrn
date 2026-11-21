import { createFileRoute } from "@tanstack/react-router";

export const config = { maxDuration: 30 };

/** Starknet desk session. Its cookie is scoped to /api/rail/starknet; no other rail reads it. */
export const Route = createFileRoute("/api/rail/starknet/session")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { handleStarknetSession } = await import("@/seats/starknet/http.server");
        return handleStarknetSession(request);
      },
      POST: async ({ request }) => {
        const { handleStarknetSession } = await import("@/seats/starknet/http.server");
        return handleStarknetSession(request);
      },
    },
  },
});
