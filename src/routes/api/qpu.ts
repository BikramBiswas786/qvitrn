import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/qpu")({
  server: {
    handlers: {
      GET: async () => {
        const { refreshStoredJob } = await import("@/lib/qvitrn/qpu-store.server");
        try {
          const result = await refreshStoredJob();
          return Response.json(result, { status: result.ok ? 200 : 503 });
        } catch (err) {
          const detail = err instanceof Error ? err.message : "job store failed";
          return Response.json({ ok: false, detail }, { status: 503 });
        }
      },
    },
  },
});
