import { createFileRoute } from "@tanstack/react-router";

export const config = { maxDuration: 120 };

/** Starknet Sepolia seat (Person 2) record endpoint. The only route that can sign with the Starknet desk key. */
export const Route = createFileRoute("/api/starknet/anchor")({
  server: {
    handlers: {
      GET: async () =>
        new Response(JSON.stringify({ ok: true, chain: "starknet", network: "Starknet Sepolia", method: "POST", dryRunByDefault: true }), {
          headers: { "content-type": "application/json", "cache-control": "no-store" },
        }),
      POST: async ({ request }) => {
        const { handleStarknetAnchor } = await import("@/seats/starknet/http.server");
        return handleStarknetAnchor(request);
      },
    },
  },
});
