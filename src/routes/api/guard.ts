import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/guard")({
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
          const { registerGuard } = await import("@/lib/qvitrn/guard.server");
          if (typeof body.accountId !== "string" || typeof body.pkHex !== "string" || typeof body.nonce !== "string") {
            return Response.json({ ok: false, detail: "Need accountId, pkHex, nonce." }, { status: 400 });
          }
          const result = await registerGuard({
            accountId: body.accountId,
            pkHex: body.pkHex,
            nonce: body.nonce,
          });
          return Response.json(result, { status: result.ok ? 200 : 400 });
        }
        if (op === "open") {
          const { openGuardedAccount } = await import("@/lib/qvitrn/guard.server");
          const result = await openGuardedAccount({
            userEcdsaPublicKeyHex: typeof body.userEcdsaPublicKeyHex === "string" ? body.userEcdsaPublicKeyHex : undefined,
            outsideEcdsaPrivateKeyHex:
              typeof body.outsideEcdsaPrivateKeyHex === "string" ? body.outsideEcdsaPrivateKeyHex : undefined,
            amount: Number(body.amount ?? 1),
          });
          return Response.json(result, { status: result.ok ? 200 : 400 });
        }
        if (op === "fund") {
          const { fundGuardedAccount } = await import("@/lib/qvitrn/guard.server");
          if (typeof body.cageId !== "string") {
            return Response.json({ ok: false, detail: "Need cageId." }, { status: 400 });
          }
          const result = await fundGuardedAccount({ cageId: body.cageId, amount: Number(body.amount ?? 1) });
          return Response.json(result, { status: result.ok ? 200 : 400 });
        }
        if (op === "prepare") {
          if (body.classicalOnly === true || body.classicalOnly === "true") {
            const { refuseClassicalOnlySpend } = await import("@/lib/qvitrn/guard.server");
            return Response.json(refuseClassicalOnlySpend(), { status: 400 });
          }
          const { prepareGuardedSpend } = await import("@/lib/qvitrn/guard.server");
          const result = await prepareGuardedSpend({
            registerSequence: String(body.registerSequence ?? ""),
            pkHex: String(body.pkHex ?? ""),
            signatureHex: String(body.signatureHex ?? ""),
            accountId: String(body.accountId ?? body.from ?? ""),
            to: String(body.to ?? ""),
            amount: Number(body.amount ?? 1),
            nonce: String(body.nonce ?? ""),
            expiry: Number(body.expiry ?? 0),
            tokenId: typeof body.tokenId === "string" ? body.tokenId : undefined,
            schedule: body.schedule !== false && body.schedule !== "false",
          });
          return Response.json(result, { status: result.ok ? 200 : 400 });
        }
        if (op === "message") {
          const { validateSpendInput, spendCanonical, spendMessageBytes } = await import("@/lib/qvitrn/guard");
          const { toHex } = await import("@/lib/qvitrn/bytes");
          const spendCheck = validateSpendInput({
            accountId: String(body.accountId ?? body.from ?? ""),
            to: String(body.to ?? ""),
            amount: Number(body.amount ?? 1),
            tokenId: typeof body.tokenId === "string" ? body.tokenId : undefined,
            nonce: String(body.nonce ?? ""),
            expiry: Number(body.expiry ?? 0),
          });
          if (!spendCheck.ok) return Response.json(spendCheck, { status: 400 });
          return Response.json({
            ok: true,
            canonical: spendCanonical(spendCheck.spend),
            messageHex: toHex(spendMessageBytes(spendCheck.spend)),
            spend: spendCheck.spend,
            detail: "Sign messageHex with the registered ML-DSA-65 secret key.",
          });
        }
        if (op === "verify") {
          const { verifyGuardReceipt } = await import("@/lib/qvitrn/guard.server");
          if (typeof body.sequence !== "string") {
            return Response.json({ ok: false, detail: "Need sequence." }, { status: 400 });
          }
          const result = await verifyGuardReceipt(body.sequence);
          return Response.json(result, { status: result.ok ? 200 : 400 });
        }
        return Response.json(
          { ok: false, detail: "op is register, open, fund, message, prepare, or verify." },
          { status: 400 },
        );
      },
    },
  },
});
