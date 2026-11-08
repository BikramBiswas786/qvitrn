import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/tthreshold")({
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
          const { registerTthresholdPolicy } = await import("@/lib/qvitrn/tthreshold.server");
          const result = registerTthresholdPolicy({
            t: Number(body.t),
            n: Number(body.n),
            pkHex: String(body.pkHex ?? ""),
            partyIds: body.partyIds as string[],
            level: body.level !== undefined ? Number(body.level) : 65,
          });
          return Response.json(result, { status: result.ok ? 200 : 400 });
        }
        if (op === "message") {
          const { validatePolicyInput, validateReleaseInput, releaseCanonical, releaseMessageBytes } = await import(
            "@/lib/qvitrn/tthreshold"
          );
          const { toHex } = await import("@/lib/qvitrn/bytes");
          const policyCheck = validatePolicyInput({
            t: Number((body.policy as { t?: number })?.t ?? body.t),
            n: Number((body.policy as { n?: number })?.n ?? body.n),
            pkHex: String((body.policy as { pkHex?: string })?.pkHex ?? body.pkHex ?? ""),
            partyIds: ((body.policy as { partyIds?: string[] })?.partyIds ?? body.partyIds) as string[],
            tokenId: (body.policy as { tokenId?: string })?.tokenId,
            level: Number((body.policy as { level?: number })?.level ?? body.level ?? 65),
          });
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
            detail: `Run the threshold ML-DSA-${policyCheck.policy.level} protocol over messageHex (T-of-N shares). Desk never sees shares.`,
          });
        }
        if (op === "round") {
          const { anchorTthresholdRound } = await import("@/lib/qvitrn/tthreshold.server");
          const result = await anchorTthresholdRound({
            policyId: String(body.policyId ?? ""),
            sessionId: String(body.sessionId ?? ""),
            round: Number(body.round) as 1 | 2 | 3,
            roundHash: String(body.roundHash ?? ""),
          });
          return Response.json(result, { status: result.ok ? 200 : 400 });
        }
        if (op === "release") {
          const { releaseTthreshold } = await import("@/lib/qvitrn/tthreshold.server");
          if (!body.policy || typeof body.policy !== "object") {
            return Response.json({ ok: false, detail: "Need policy." }, { status: 400 });
          }
          const policyBody = body.policy as {
            t: number;
            n: number;
            level?: number;
            pkHex: string;
            partyIds: string[];
            tokenId?: string;
          };
          const level = (policyBody.level === 44 || policyBody.level === 65 || policyBody.level === 87)
            ? policyBody.level
            : 65;
          const result = await releaseTthreshold({
            policy: {
              v: "q-vitrn/tthreshold-policy@1",
              t: policyBody.t,
              n: policyBody.n,
              level,
              pkHex: policyBody.pkHex,
              partyIds: policyBody.partyIds,
              tokenId: policyBody.tokenId ?? "0.0.11345194",
              scheme: `threshold-ml-dsa-${level}`,
            },
            cageId: String(body.cageId ?? ""),
            beneficiary: String(body.beneficiary ?? ""),
            amount: Number(body.amount),
            nonce: String(body.nonce ?? ""),
            signatureHex: String(body.signatureHex ?? ""),
            active: body.active as number[],
            rounds: body.rounds as {
              round1Hash: string;
              round2Hash: string;
              round3Hash: string;
              roundsRoot: string;
            },
            sessionId: typeof body.sessionId === "string" ? body.sessionId : undefined,
            schedule: body.schedule === true || body.schedule === "true",
          });
          return Response.json(result, { status: result.ok ? 200 : 400 });
        }
        if (op === "verify") {
          const { verifyTthresholdAnchor } = await import("@/lib/qvitrn/tthreshold.server");
          if (typeof body.sequence !== "string") {
            return Response.json({ ok: false, detail: "Need sequence." }, { status: 400 });
          }
          const result = await verifyTthresholdAnchor(body.sequence);
          return Response.json(result, { status: result.ok ? 200 : 400 });
        }
        return Response.json(
          { ok: false, detail: "op is register, message, round, release, or verify." },
          { status: 400 },
        );
      },
    },
  },
});
