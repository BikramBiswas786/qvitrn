import { createFileRoute } from "@tanstack/react-router";

/** Hedera seat (Person 3) live-write session. Separate from the shared /api/rail/session. */
export const Route = createFileRoute("/api/rail/hedera/session")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { handleHederaSession } = await import("@/lib/actionguard/seats/hedera/http.server");
        return handleHederaSession(request);
      },
      POST: async ({ request }) => {
        const { handleHederaSession } = await import("@/lib/actionguard/seats/hedera/http.server");
        return handleHederaSession(request);
      },
    },
  },
});
