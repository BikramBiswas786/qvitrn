import { createFileRoute } from "@tanstack/react-router";

export const config = { maxDuration: 300 };

/**
 * Person 1 rail: Midnight Preview only. POST seals one checked statement; GET returns the pinned desk keys.
 * This route imports only Midnight code (src/lib/midnight). It never reaches Starknet or Hedera.
 */
export const Route = createFileRoute("/api/rail/midnight")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { handleMidnightKeys } = await import("@/lib/midnight/desk-http.mjs");
        return handleMidnightKeys(request);
      },
      POST: async ({ request }) => {
        const { handleMidnightAnchor } = await import("@/lib/midnight/desk-http.mjs");
        const { midnightDeps } = await import("@/lib/midnight/desk-deps.server");
        return handleMidnightAnchor(request, await midnightDeps());
      },
    },
  },
});
