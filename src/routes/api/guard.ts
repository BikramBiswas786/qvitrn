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
        if (op === "commit") {
          const { commitGuardedSpend } = await import("@/lib/qvitrn/guard.server");
          const commit = body.commit as {
            accountId: string;
            to: string;
            amount: number;
            tokenId: string;
            nonce: string;
            revealAfter: number;
            windowSeconds: number;
            spendHash: string;
          };
          if (!commit || typeof commit !== "object") {
            return Response.json({ ok: false, detail: "Need commit object." }, { status: 400 });
          }
          const result = await commitGuardedSpend({
            registerSequence: String(body.registerSequence ?? ""),
            pkHex: String(body.pkHex ?? ""),
            signatureHex: String(body.signatureHex ?? ""),
            commit: { v: "q-vitrn/guard-commit@1", ...commit },
          });
          return Response.json(result, { status: result.ok ? 200 : 400 });
        }
        if (op === "reveal") {
          const { revealGuardedSpend } = await import("@/lib/qvitrn/guard.server");
          const spend = body.spend as {
            accountId: string;
            to: string;
            amount: number;
            tokenId: string;
            nonce: string;
            expiry: number;
          };
          if (!spend || typeof spend !== "object") {
            return Response.json({ ok: false, detail: "Need spend object." }, { status: 400 });
          }
          const result = await revealGuardedSpend({
            commitSequence: String(body.commitSequence ?? ""),
            registerSequence: String(body.registerSequence ?? ""),
            pkHex: String(body.pkHex ?? ""),
            spendSignatureHex: String(body.spendSignatureHex ?? body.signatureHex ?? ""),
            spend: { v: "q-vitrn/guard-spend@1", ...spend },
            schedule: body.schedule !== false && body.schedule !== "false",
          });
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
        if (op === "bond-post") {
          const { postGuardBond } = await import("@/lib/qvitrn/guard-bond.server");
          const result = await postGuardBond({
            commitHash: String(body.commitHash ?? ""),
            spender: String(body.spender ?? ""),
            challenger: String(body.challenger ?? ""),
            challengerEcdsaPrivateKeyHex: String(body.challengerEcdsaPrivateKeyHex ?? ""),
            bondAmount: body.bondAmount !== undefined ? Number(body.bondAmount) : undefined,
            nonce: String(body.nonce ?? ""),
          });
          return Response.json(result, { status: result.ok ? 200 : 400 });
        }
        if (op === "bond-return") {
          const { returnGuardBond } = await import("@/lib/qvitrn/guard-bond.server");
          if (!body.bond || typeof body.bond !== "object") {
            return Response.json({ ok: false, detail: "Need bond object." }, { status: 400 });
          }
          const bond = body.bond as {
            commitHash: string;
            bondCageId: string;
            spender: string;
            challenger: string;
            bondAmount: number;
            tokenId: string;
            nonce: string;
          };
          const result = await returnGuardBond({
            bond: { v: "q-vitrn/guard-bond@1", ...bond },
            revealSequence: String(body.revealSequence ?? ""),
            challengerEcdsaPrivateKeyHex: String(body.challengerEcdsaPrivateKeyHex ?? ""),
          });
          return Response.json(result, { status: result.ok ? 200 : 400 });
        }
        if (op === "bond-slash") {
          const slashMode = String(body.mode ?? "bond-2of2");
          if (slashMode === "threshold-2of3-mldsa65") {
            const { slashGuardBondThreshold } = await import("@/lib/qvitrn/guard-bond.server");
            if (!body.bond || typeof body.bond !== "object") {
              return Response.json({ ok: false, detail: "Need bond object." }, { status: 400 });
            }
            const bond = body.bond as {
              commitHash: string; bondCageId: string; spender: string; challenger: string;
              bondAmount: number; tokenId: string; nonce: string;
            };
            const reason = body.reason === "equivocation" ? "equivocation" : "early-reveal";
            const result = await slashGuardBondThreshold({
              bond: { v: "q-vitrn/guard-bond@1", ...bond },
              reason,
              evidence: (body.evidence as Record<string, unknown>) ?? {},
              challengerEcdsaPrivateKeyHex: String(body.challengerEcdsaPrivateKeyHex ?? ""),
              policyId: String(body.policyId ?? ""),
              pk65Hex: String(body.pk65Hex ?? ""),
              signatureHex: String(body.signatureHex ?? ""),
              nonce: String(body.nonce ?? ""),
              active: Array.isArray(body.active) ? (body.active as number[]) : undefined,
              rounds: body.rounds as { roundsRoot: string } | undefined,
            });
            return Response.json({ ...result, mode: "threshold-2of3-mldsa65" }, { status: result.ok ? 200 : 400 });
          }
          const { slashGuardBond } = await import("@/lib/qvitrn/guard-bond.server");
          if (!body.bond || typeof body.bond !== "object") {
            return Response.json({ ok: false, detail: "Need bond object." }, { status: 400 });
          }
          const bond = body.bond as {
            commitHash: string;
            bondCageId: string;
            spender: string;
            challenger: string;
            bondAmount: number;
            tokenId: string;
            nonce: string;
          };
          const reason = body.reason === "equivocation" ? "equivocation" : "early-reveal";
          const result = await slashGuardBond({
            bond: { v: "q-vitrn/guard-bond@1", ...bond },
            reason,
            evidence: (body.evidence as Record<string, unknown>) ?? {},
            challengerEcdsaPrivateKeyHex: String(body.challengerEcdsaPrivateKeyHex ?? ""),
          });
          return Response.json(result, { status: result.ok ? 200 : 400 });
        }

        if (op === "bond-slash-threshold") {
          const { slashGuardBondThreshold } = await import("@/lib/qvitrn/guard-bond.server");
          if (!body.bond || typeof body.bond !== "object") {
            return Response.json({ ok: false, detail: "Need bond object." }, { status: 400 });
          }
          const bond = body.bond as {
            commitHash: string;
            bondCageId: string;
            spender: string;
            challenger: string;
            bondAmount: number;
            tokenId: string;
            nonce: string;
          };
          const reason = body.reason === "equivocation" ? "equivocation" : "early-reveal";
          const result = await slashGuardBondThreshold({
            bond: { v: "q-vitrn/guard-bond@1", ...bond },
            reason,
            evidence: (body.evidence as Record<string, unknown>) ?? {},
            challengerEcdsaPrivateKeyHex: String(body.challengerEcdsaPrivateKeyHex ?? ""),
            policyId: String(body.policyId ?? ""),
            pk65Hex: String(body.pk65Hex ?? ""),
            signatureHex: String(body.signatureHex ?? ""),
            nonce: String(body.nonce ?? ""),
            active: Array.isArray(body.active) ? (body.active as number[]) : undefined,
            rounds: body.rounds as { roundsRoot: string } | undefined,
          });
          return Response.json(result, { status: result.ok ? 200 : 400 });
        }
        if (op === "bond-verify") {
          const { readGuardBondNote } = await import("@/lib/qvitrn/guard-bond.server");
          if (typeof body.sequence !== "string") {
            return Response.json({ ok: false, detail: "Need sequence." }, { status: 400 });
          }
          const result = await readGuardBondNote(body.sequence);
          return Response.json(result, { status: result.ok ? 200 : 400 });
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
          { ok: false, detail: "op is register, open, fund, message, prepare, commit, reveal, bond-post, bond-return, bond-slash, bond-slash-threshold, bond-verify, or verify." },
          { status: 400 },
        );
      },
    },
  },
});
