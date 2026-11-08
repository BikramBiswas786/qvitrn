import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/tescrow")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        let body: Record<string, unknown>;
        try {
          body = (await request.json()) as Record<string, unknown>;
        } catch {
          return Response.json({ ok: false, detail: "JSON body required." }, { status: 400 });
        }
        const op = body.op;
        if (op === "register") {
          const { registerTescrowPolicy } = await import("@/lib/qvitrn/tescrow.server");
          const parties = body.parties;
          const k = body.k;
          if (!Array.isArray(parties) || typeof k !== "number") {
            return Response.json({ ok: false, detail: "Need k and parties[]." }, { status: 400 });
          }
          const result = registerTescrowPolicy({
            k,
            parties: parties as { id: string; pkHex: string }[],
          });
          return Response.json(result, { status: result.ok ? 200 : 400 });
        }
        if (op === "message") {
          const { validatePolicyInput, validateReleaseInput, releaseCanonical, releaseMessageBytes } = await import(
            "@/lib/qvitrn/tescrow"
          );
          const { toHex } = await import("@/lib/qvitrn/bytes");
          if (!body.policy || typeof body.policy !== "object") {
            return Response.json({ ok: false, detail: "Need policy." }, { status: 400 });
          }
          const policyBody = body.policy as { k: number; parties: { id: string; pkHex: string }[]; tokenId?: string };
          const policyCheck = validatePolicyInput(policyBody);
          if (!policyCheck.ok) return Response.json(policyCheck, { status: 400 });
          const releaseCheck = validateReleaseInput({
            policyId: policyCheck.policyId,
            cageId: String(body.cageId ?? ""),
            beneficiary: String(body.beneficiary ?? ""),
            amount: Number(body.amount),
            tokenId: policyCheck.policy.tokenId,
            nonce: String(body.nonce ?? ""),
          });
          if (!releaseCheck.ok) return Response.json(releaseCheck, { status: 400 });
          return Response.json({
            ok: true,
            policyId: policyCheck.policyId,
            canonical: releaseCanonical(releaseCheck.release),
            messageHex: toHex(releaseMessageBytes(releaseCheck.release)),
            release: releaseCheck.release,
            detail: "Sign messageHex with each approving party's ML-DSA-65 secret key.",
          });
        }
        if (op === "release") {
          const { releaseTescrow } = await import("@/lib/qvitrn/tescrow.server");
          if (!body.policy || typeof body.policy !== "object" || !Array.isArray(body.approvals)) {
            return Response.json({ ok: false, detail: "Need policy and approvals[]." }, { status: 400 });
          }
          const policyBody = body.policy as { k: number; parties: { id: string; pkHex: string }[]; tokenId?: string; v?: string; m?: number };
          const result = await releaseTescrow({
            policy: {
              v: "q-vitrn/tescrow-policy@1",
              k: policyBody.k,
              m: policyBody.m ?? policyBody.parties.length,
              parties: policyBody.parties,
              tokenId: policyBody.tokenId ?? "0.0.11345194",
            },
            cageId: String(body.cageId ?? ""),
            beneficiary: String(body.beneficiary ?? ""),
            amount: Number(body.amount),
            nonce: String(body.nonce ?? ""),
            approvals: body.approvals as { partyId: string; signatureHex: string }[],
            schedule: body.schedule === true || body.schedule === "true",
          });
          return Response.json(result, { status: result.ok ? 200 : 400 });
        }
        if (op === "verify") {
          const { verifyTescrowAnchor } = await import("@/lib/qvitrn/tescrow.server");
          if (typeof body.sequence !== "string") {
            return Response.json({ ok: false, detail: "Need sequence." }, { status: 400 });
          }
          const result = await verifyTescrowAnchor(body.sequence);
          return Response.json(result, { status: result.ok ? 200 : 400 });
        }
        return Response.json(
          { ok: false, detail: "op is register, message, release, or verify." },
          { status: 400 },
        );
      },
    },
  },
});
