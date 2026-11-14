import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/action-guard")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { handleActionGuard } = await import("@/lib/actionguard/http.mjs");
        return handleActionGuard(request);
      },
      POST: async ({ request }) => {
        const { handleActionGuard } = await import("@/lib/actionguard/http.mjs");
        return handleActionGuard(request);
      },
    },
  },
});
