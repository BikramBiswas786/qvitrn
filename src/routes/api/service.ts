import { createFileRoute } from "@tanstack/react-router";

/**
 * Plain JSON doors to the desk actions the pages call through server functions
 * (desk circuit, stamp/batch/consume seals, rollup, check, fault). Same server code,
 * same caps; this only lets the /start runner and scripts reach them with fetch.
 */
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
}

export const Route = createFileRoute("/api/service")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (Number(request.headers.get("content-length") ?? 0) > 65_536) return json({ ok: false, detail: "Body too large." }, 413);
        let body: Record<string, unknown>;
        try {
          body = (await request.json()) as Record<string, unknown>;
        } catch {
          return json({ ok: false, detail: "Send JSON." }, 400);
        }
        const { clientIp, rateLimit } = await import("@/lib/qvitrn/rate-limit.server");
        const limited = await rateLimit("service-ip", clientIp(request), 120, 3_600_000);
        if (!limited.ok) return json({ ok: false, detail: limited.detail }, 429);
        const ledger = await import("@/lib/qvitrn/ledger.server");
        const str = (v: unknown) => (typeof v === "string" ? v : "");
        switch (body.op) {
          case "anchor-intent": {
            const r = await ledger.submitAnchor({ intent: body.intent, publicKeyHex: str(body.publicKeyHex), signatureHex: str(body.signatureHex) });
            return json({ ok: r.status === "anchored", ...r }, r.status === "anchored" ? 200 : 400);
          }
          case "anchor-job": {
            const r = await ledger.submitJob({
              job: body.job,
              publicKeyHex: str(body.publicKeyHex),
              signatureHex: str(body.signatureHex),
              payerSignatureHex: str(body.payerSignatureHex) || undefined,
            });
            return json({ ok: r.status === "anchored", ...r }, r.status === "anchored" ? 200 : 400);
          }
          case "rollup": {
            const leaves = Array.isArray(body.leaves) ? body.leaves.map((l) => String(l).trim()) : [];
            const r = await ledger.submitRollup({ leaves, payee: str(body.payee).trim() });
            return json({ ok: r.status === "anchored", ...r }, r.status === "anchored" ? 200 : 400);
          }
          case "rollup-verify": {
            const r = await ledger.verifyRollup({
              sequence: str(body.sequence),
              leaf: str(body.leaf),
              proof: Array.isArray(body.proof) ? body.proof.map(String) : [],
            } as Parameters<typeof ledger.verifyRollup>[0]);
            return json(r, 200);
          }
          case "check": {
            const r = await ledger.findSeal(str(body.digest), str(body.sequence));
            return json(r, 200);
          }
          case "fault": {
            const r = await ledger.demonstrateOmission(str(body.leaf) || "omitted");
            return json(r, 200);
          }
          case "precheck": {
            // Free, read-only: would a seal for this account pass the limits right now?
            const r = await ledger.sealPrecheck({ payee: str(body.payee).trim(), pk: str(body.pk) || undefined });
            return json({ ...r, limits: ledger.SEAL_LIMITS }, 200);
          }
          case "desk": {
            return json(await ledger.readDeskStatus(), 200);
          }
          default:
            return json({ ok: false, detail: "op is anchor-intent, anchor-job, rollup, rollup-verify, check, fault, precheck or desk." }, 400);
        }
      },
    },
  },
});
