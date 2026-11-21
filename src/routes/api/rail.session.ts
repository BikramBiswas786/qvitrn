import { createFileRoute } from "@tanstack/react-router";
import { asChain } from "@/lib/actionguard/seats/ids.mjs";
import { issueRailSession, publicOrigin, railJson, sameOrigin } from "@/lib/actionguard/seats/guard.server";

export const Route = createFileRoute("/api/rail/session")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!sameOrigin(request)) return railJson({ ok: false, detail: "This request did not come from this site." }, 403);
        let body: { chain?: string; seat?: string; deskId?: string };
        try { body = (await request.json()) as { chain?: string; seat?: string; deskId?: string }; } catch { return railJson({ ok: false, detail: "The request was not JSON." }, 400); }
        const chain = asChain(body.chain || body.seat);
        if (!chain) return railJson({ ok: false, detail: "Pick Hedera." }, 400);
        if (chain === "midnight") return railJson({ ok: false, detail: "Midnight Preview has its own session at /api/rail/midnight/session." }, 410);
        if (chain === "starknet") return railJson({ ok: false, detail: "Starknet Sepolia has its own session at /api/rail/starknet/session." }, 410);
        const issued = issueRailSession(request, chain, String(body.deskId || ""));
        if (!issued.ok) return issued.response;
        return railJson(issued.body, 200, [issued.cookie]);
      },
      GET: async ({ request }) => {
        return railJson({ ok: true, origin: publicOrigin(request).replace(/https?:\/\//, ""), networks: ["Hedera testnet"] });
      },
    },
  },
});
