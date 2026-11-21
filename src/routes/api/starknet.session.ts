import { createFileRoute } from "@tanstack/react-router";

/** Starknet Sepolia seat (Person 2) write session. Starknet only. */
export const Route = createFileRoute("/api/starknet/session")({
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
