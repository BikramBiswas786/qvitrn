import { createFileRoute } from "@tanstack/react-router";

export const config = { maxDuration: 30 };

/** Midnight desk session. Its cookie is scoped to /api/rail/midnight; no other rail reads it. */
export const Route = createFileRoute("/api/rail/midnight/session")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { handleMidnightSession } = await import("@/lib/midnight/desk-http.mjs");
        const { midnightDeps } = await import("@/lib/midnight/desk-deps.server");
        return handleMidnightSession(request, await midnightDeps());
      },
    },
  },
});
