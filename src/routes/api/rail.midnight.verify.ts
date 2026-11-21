import { createFileRoute } from "@tanstack/react-router";

export const config = { maxDuration: 30 };

/** Verify a Midnight seal under the pinned desk keys only. Keys in the request are ignored. */
export const Route = createFileRoute("/api/rail/midnight/verify")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { handleMidnightVerify } = await import("@/seats/midnight/lib/desk-http.mjs");
        const { midnightDeps } = await import("@/seats/midnight/lib/desk-deps.server");
        return handleMidnightVerify(request, await midnightDeps());
      },
    },
  },
});
