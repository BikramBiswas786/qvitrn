import { createFileRoute } from "@tanstack/react-router";
import { challengeBridgeFraud, openBridgeFraudClaim } from "@/lib/qvitrn/bridge-fraud.server";
import { BRIDGE_FRAUD_HONESTY, type BridgeFraudChallenge, type BridgeFraudClaim } from "@/lib/qvitrn/bridge-fraud";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

export const Route = createFileRoute("/api/bridge-fraud")({
  server: {
    handlers: {
      GET: async () => json({ ok: true, honesty: BRIDGE_FRAUD_HONESTY, prototype: true, noTvl: true }),
      POST: async ({ request }) => {
        let body: Record<string, unknown>;
        try {
          body = (await request.json()) as Record<string, unknown>;
        } catch {
          return json({ ok: false, detail: "Parse error." }, 400);
        }
        const op = String(body.op ?? "");
        if (op === "claim") {
          const result = await openBridgeFraudClaim({ claim: body.claim as BridgeFraudClaim });
          return json({ ...result, mode: body.mode ? String(body.mode) : "optimistic-fraud" }, result.ok ? 200 : 400);
        }
        if (op === "challenge") {
          const result = await challengeBridgeFraud({
            claim: body.claim as BridgeFraudClaim,
            challenge: body.challenge as BridgeFraudChallenge,
            signatureHex: String(body.signatureHex ?? ""),
            pkHex: String(body.pkHex ?? ""),
            challengerAccountId: String(body.challengerAccountId ?? ""),
          });
          return json({ ...result, mode: body.mode ? String(body.mode) : "optimistic-fraud" }, result.ok ? 200 : 400);
        }
        return json({ ok: false, detail: "op must be claim | challenge." }, 400);
      },
    },
  },
});
