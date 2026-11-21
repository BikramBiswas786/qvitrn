import { createFileRoute } from "@tanstack/react-router";
import { railJson, sameOrigin, type RailBody } from "@/lib/actionguard/seats/guard.server";
import { buildIntent, canonicalIntent, intentDigest, verifyIntent } from "@/lib/qvitrn/pq-bridge";

/**
 * Index of the three per-seat rails, and the cross-rail intent check.
 * This route imports no chain signer. Writes happen only at /api/rail/<chain>,
 * each of which imports only its own chain's signer and env.
 */

const RAILS = { hedera: "/api/rail/hedera", starknet: "/api/rail/starknet", midnight: "/api/rail/midnight" } as const;

function intentCheck(request: Request, body: RailBody) {
  if (!sameOrigin(request)) return railJson({ ok: false, writes: [], detail: "This request did not come from this site." }, 403);
  const built = buildIntent(body);
  if (!built.ok) return railJson({ ok: false, writes: [], detail: built.detail }, 400);
  const intent = built.intent;
  if (intent.source === "midnight" || intent.dest === "midnight") {
    return railJson({ ok: false, writes: [], detail: "Midnight Preview is a separate seat and is not part of the shared intent check. Pick Hedera and Starknet." }, 403);
  }
  const canonical = canonicalIntent(intent);
  const digest = intentDigest(intent);
  const base = { dryRun: true, mainnet: false, atomic: false, writes: [] as never[], intent, canonical, digest };
  const liveAsked = body.dryRun === false || body.confirm === "testnet-move";
  const liveNote = liveAsked ? " A live cross-rail move is turned off. Each seat anchors on its own pages." : "";
  if (!body.signature || !body.publicKey) {
    return railJson({
      ...base,
      ok: true,
      verified: false,
      signedBy: "none",
      detail: `Unsigned intent. Sign the canonical text with ML-DSA-65 in your browser and send the signature back to check it. The server does not sign for you.${liveNote}`,
    });
  }
  const verified = verifyIntent(intent, body.signature, body.publicKey);
  if (!verified) {
    return railJson({ ...base, ok: false, verified: false, signedBy: "browser", detail: `ML-DSA-65 verification failed. No rail was written.${liveNote}` }, 400);
  }
  return railJson({
    ...base,
    ok: true,
    verified: true,
    signedBy: "browser",
    signature: body.signature,
    publicKey: body.publicKey,
    detail: `ML-DSA-65 verified against the key your browser made. This is an intent seal, not a bridge: nothing moved and no rail was written.${liveNote}`,
  });
}

export const Route = createFileRoute("/api/rail")({
  server: {
    handlers: {
      GET: async () => railJson({ ok: true, mainnet: false, rails: RAILS, intent: "/bridge", networks: ["Hedera testnet", "Starknet Sepolia", "Midnight Preview"] }),
      POST: async ({ request }) => {
        let body: RailBody;
        try { body = (await request.json()) as RailBody; } catch { return railJson({ ok: false, detail: "The request was not JSON." }, 400); }
        if (body.op === "bridge" || body.op === "intent") return intentCheck(request, body);
        return railJson({ ok: false, rails: RAILS, detail: "This address does not write. POST to the rail for your seat: /api/rail/hedera, /api/rail/starknet, or /api/rail/midnight." }, 410);
      },
    },
  },
});
