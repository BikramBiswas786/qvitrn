import { createFileRoute } from "@tanstack/react-router";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
}

/**
 * q-vitrn/seal@1 batch API. GET: format, limits, price. POST op=precheck (free) or op=seal
 * (after the 1 QVUSD payment). The browser computes the leaves; files never leave it.
 */
export const Route = createFileRoute("/api/seal")({
  server: {
    handlers: {
      GET: async () => {
        const { SEAL_LIMITS } = await import("@/lib/qvitrn/seal.server");
        const { MATERIAL_TOPIC_ID, LEGACY_MATERIAL_TOPIC_ID } = await import("@/lib/qvitrn/constants");
        return json({
          ok: true,
          spec: "/tools/SEAL-SPEC.md",
          verifier: "/tools/verify.mjs",
          domain: "q-vitrn/seal@1",
          alg: "ML-DSA-65",
          mainTopic: "0.0.11345042",
          materialTopic: MATERIAL_TOPIC_ID,
          legacyMaterialTopic: LEGACY_MATERIAL_TOPIC_ID,
          materialAdminKey: false,
          limits: SEAL_LIMITS,
          ops: {
            precheck: "{op, payer, leaves: [{length, leaf}], root?, publicKeyHex, signatureHex, announcement?} -> request + requestHash to pay (free)",
            seal: "same + spend {evm, nonce, request, publicKeyHex, signatureHex} (pay in this request, checked before any charge) or payment {authHash, sequence?} (an earlier payment) -> sequence, root, proofs[]; a big batch answers 202 step=continue: send the same body with payment.authHash again",
          },
        });
      },
      POST: async ({ request }) => {
        if (Number(request.headers.get("content-length") ?? 0) > 1_500_000) return json({ ok: false, detail: "Body too large." }, 413);
        let body: Record<string, unknown>;
        try {
          body = (await request.json()) as Record<string, unknown>;
        } catch {
          return json({ ok: false, detail: "Send JSON." }, 400);
        }
        const { clientIp, rateLimit } = await import("@/lib/qvitrn/rate-limit.server");
        const limited = await rateLimit("seal-ip", clientIp(request), 600, 3_600_000);
        if (!limited.ok) return json({ ok: false, detail: limited.detail }, 429);
        const seal = await import("@/lib/qvitrn/seal.server");
        if (body.op === "precheck") {
          const r = await seal.precheck(body);
          return json(r, r.ok ? 200 : (r as { status: number }).status);
        }
        if (body.op === "seal") {
          const r = await seal.sealBatch(body, request);
          return json(r, r.ok ? 200 : (r as { status: number }).status);
        }
        return json({ ok: false, detail: "op is precheck or seal." }, 400);
      },
    },
  },
});
