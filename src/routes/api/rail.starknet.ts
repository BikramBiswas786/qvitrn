import { createFileRoute } from "@tanstack/react-router";

export const config = { maxDuration: 300 };

/**
 * Starknet Sepolia seat (Person 2) record endpoint. The only route that can sign with the Starknet desk key.
 * The browser signs the digest with ML-DSA-65; this route verifies it and, for a live write with a
 * Starknet session, records it. Handler: src/seats/starknet/http.server.ts.
 */
export const Route = createFileRoute("/api/rail/starknet")({
  server: {
    handlers: {
      GET: async () =>
        new Response(JSON.stringify({ ok: true, chain: "starknet", network: "Starknet Sepolia", method: "POST", dryRunByDefault: true, session: "/api/rail/starknet/session" }), {
          headers: { "content-type": "application/json", "cache-control": "no-store" },
        }),
      POST: async ({ request }) => {
        const { handleStarknetAnchor } = await import("@/seats/starknet/http.server");
        return handleStarknetAnchor(request);
      },
    },
  },
});
