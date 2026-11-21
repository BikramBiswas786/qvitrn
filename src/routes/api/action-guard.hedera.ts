import { createFileRoute } from "@tanstack/react-router";

export const config = { maxDuration: 300 };

/**
 * Person 3 (Hedera testnet) Action Guard writes: approve-report, anchor-evidence, anchor-public.
 * This route imports only the Hedera seat. It never reaches Midnight or Starknet.
 */
export const Route = createFileRoute("/api/action-guard/hedera")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { handleHederaActionGuard } = await import("@/lib/actionguard/seats/hedera/action-guard.server");
        return handleHederaActionGuard(request);
      },
    },
  },
});
