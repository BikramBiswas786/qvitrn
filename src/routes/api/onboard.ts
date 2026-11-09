import { createFileRoute } from "@tanstack/react-router";
import { FAUCET_EVM, FAUCET_GUARDIANS, FAUCET_ID, FAUCET_THRESHOLD, GATE_EVM, GATE_ID, ONBOARD_CREDIT, ONBOARD_HBAR, ONBOARD_QVUSD, ONBOARD_TOPIC_ID } from "@/lib/qvitrn/onboard-core.mjs";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
}

export const Route = createFileRoute("/api/onboard")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { faucetStatus, GATE_HONESTY, newOnboardNonce, ONBOARD_LIMITS, ONBOARD_SOURCE, walletStatus } = await import("@/lib/qvitrn/onboard.server");
        const params = new URL(request.url).searchParams;
        const evm = (params.get("evm") ?? "").toLowerCase();
        const base = {
          gate: GATE_ID,
          gateEvm: GATE_EVM,
          topic: ONBOARD_TOPIC_ID,
          starter: { hbar: ONBOARD_HBAR, qvusd: ONBOARD_QVUSD, credit: ONBOARD_CREDIT },
          limits: ONBOARD_LIMITS,
          honesty: GATE_HONESTY,
          source: ONBOARD_SOURCE,
          faucet: { id: FAUCET_ID, evm: FAUCET_EVM, guardians: FAUCET_GUARDIANS, threshold: FAUCET_THRESHOLD },
        };
        if (params.get("faucet") === "1") {
          try {
            return json({ ok: true, ...base, faucetStatus: await faucetStatus() });
          } catch {
            return json({ ok: false, detail: "The mirror or the relay did not answer. Try again." }, 503);
          }
        }
        if (!/^0x[0-9a-f]{40}$/.test(evm)) return json({ ok: true, ...base });
        try {
          const status = await walletStatus(evm);
          return json({ ok: true, ...base, status, nonce: status.onboarded ? null : newOnboardNonce(evm) });
        } catch {
          return json({ ok: false, detail: "The mirror or the relay did not answer. Try again." }, 503);
        }
      },
      POST: async ({ request }) => {
        if (Number(request.headers.get("content-length") ?? 0) > 32_768) return json({ ok: false, detail: "Body too large." }, 413);
        let body: Record<string, unknown>;
        try {
          body = (await request.json()) as Record<string, unknown>;
        } catch {
          return json({ ok: false, detail: "Send JSON." }, 400);
        }
        const { onboard, spend, refund } = await import("@/lib/qvitrn/onboard.server");
        const result = body.op === "spend" ? await spend(request, body) : body.op === "refund" ? await refund(request, body) : await onboard(request, body);
        return json(result, result.ok ? 200 : result.status);
      },
    },
  },
});
