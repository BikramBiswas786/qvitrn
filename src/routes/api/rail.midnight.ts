import { createFileRoute } from "@tanstack/react-router";

export const config = { maxDuration: 300 };

/**
 * Person 1 rail: Midnight Preview only. POST seals one checked statement; GET returns the pinned desk keys.
 * This route imports only Midnight code (src/seats/midnight). It never reaches Starknet or Hedera.
 */
export const Route = createFileRoute("/api/rail/midnight")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { handleMidnightKeys } = await import("@/seats/midnight/lib/desk-http.mjs");
        return handleMidnightKeys(request);
      },
      POST: async ({ request }) => {
        const { handleMidnightAnchor } = await import("@/seats/midnight/lib/desk-http.mjs");
        const { midnightDeps } = await import("@/seats/midnight/lib/desk-deps.server");
        return handleMidnightAnchor(request, await midnightDeps());
      },
    },
  },
});
