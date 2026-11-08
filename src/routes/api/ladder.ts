import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/ladder")({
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
        if (op === "preview") {
          const { previewLadderRung } = await import("@/lib/qvitrn/ladder.server");
          const result = previewLadderRung({
            amount: Number(body.amount),
            thresholdAmount: body.thresholdAmount !== undefined ? Number(body.thresholdAmount) : undefined,
          });
          return Response.json(result, { status: result.ok ? 200 : 400 });
        }
        if (op === "register") {
          const { registerLadderPolicy } = await import("@/lib/qvitrn/ladder.server");
          const result = registerLadderPolicy({
            thresholdAmount: body.thresholdAmount !== undefined ? Number(body.thresholdAmount) : undefined,
            pk44Hex: String(body.pk44Hex ?? ""),
            pk65Hex: String(body.pk65Hex ?? ""),
            t: Number(body.t ?? 2),
            n: Number(body.n ?? 3),
            partyIds: (body.partyIds as string[]) ?? ["alice", "bob", "carol"],
          });
          return Response.json(result, { status: result.ok ? 200 : 400 });
        }
        if (op === "message") {
          const { validatePolicyInput, validatePaymentInput, paymentCanonical, paymentMessageBytes } = await import(
            "@/lib/qvitrn/ladder"
          );
          const { toHex } = await import("@/lib/qvitrn/bytes");
          const policyCheck = validatePolicyInput({
            thresholdAmount: body.thresholdAmount !== undefined ? Number(body.thresholdAmount) : undefined,
            pk44Hex: String((body.policy as { pk44Hex?: string })?.pk44Hex ?? body.pk44Hex ?? ""),
            pk65Hex: String((body.policy as { pk65Hex?: string })?.pk65Hex ?? body.pk65Hex ?? ""),
            t: Number((body.policy as { t?: number })?.t ?? body.t ?? 2),
            n: Number((body.policy as { n?: number })?.n ?? body.n ?? 3),
            partyIds: ((body.policy as { partyIds?: string[] })?.partyIds ?? body.partyIds ?? [
              "alice",
              "bob",
              "carol",
            ]) as string[],
            tokenId: (body.policy as { tokenId?: string })?.tokenId,
          });
          if (!policyCheck.ok) return Response.json(policyCheck, { status: 400 });
          const paymentCheck = validatePaymentInput({
            policyId: policyCheck.policyId,
            cageId: String(body.cageId ?? ""),
            beneficiary: String(body.beneficiary ?? ""),
            amount: Number(body.amount),
            tokenId: policyCheck.policy.tokenId,
            nonce: String(body.nonce ?? ""),
            thresholdAmount: policyCheck.policy.thresholdAmount,
          });
          if (!paymentCheck.ok) return Response.json(paymentCheck, { status: 400 });
          return Response.json({
            ok: true,
            policyId: policyCheck.policyId,
            rung: paymentCheck.payment.rung,
            canonical: paymentCanonical(paymentCheck.payment),
            messageHex: toHex(paymentMessageBytes(paymentCheck.payment)),
            payment: paymentCheck.payment,
            detail: `Sign messageHex with the ${paymentCheck.payment.rung} rung key material.`,
          });
        }
        if (op === "release") {
          const { releaseLadderPayment } = await import("@/lib/qvitrn/ladder.server");
          if (!body.policy || typeof body.policy !== "object") {
            return Response.json({ ok: false, detail: "Need policy." }, { status: 400 });
          }
          const policyBody = body.policy as {
            thresholdAmount?: number;
            pk44Hex: string;
            pk65Hex: string;
            t: number;
            n: number;
            partyIds: string[];
            tokenId?: string;
          };
          const result = await releaseLadderPayment({
            policy: {
              v: "q-vitrn/ladder-policy@1",
              thresholdAmount: policyBody.thresholdAmount ?? 5,
              pk44Hex: policyBody.pk44Hex,
              pk65Hex: policyBody.pk65Hex,
              t: policyBody.t,
              n: policyBody.n,
              partyIds: policyBody.partyIds,
              tokenId: policyBody.tokenId ?? "0.0.11345194",
            },
            cageId: String(body.cageId ?? ""),
            beneficiary: String(body.beneficiary ?? ""),
            amount: Number(body.amount),
            nonce: String(body.nonce ?? ""),
            signatureHex: String(body.signatureHex ?? ""),
            rung: body.rung === "fast-44" || body.rung === "value-65" ? body.rung : undefined,
            active: Array.isArray(body.active) ? body.active.map(Number) : undefined,
            rounds: body.rounds as
              | { round1Hash: string; round2Hash: string; round3Hash: string; roundsRoot: string }
              | undefined,
            schedule: body.schedule !== false && body.schedule !== "false",
            mode: body.mode === "rung-policy-w11" ? "rung-policy-w11" : "rung-policy",
            mldsaBatchProof: body.mldsaBatchProof as
              | { rootHex: string; pqSound: true; level?: number; n?: number; scheme?: string }
              | undefined,
          });
          const status = result.ok ? 200 : "refused" in result && result.refused ? 403 : 400;
          return Response.json(result, { status });
        }
        if (op === "verify") {
          const { readLadderAnchor } = await import("@/lib/qvitrn/ladder.server");
          if (typeof body.sequence !== "string") {
            return Response.json({ ok: false, detail: "Need sequence." }, { status: 400 });
          }
          const result = await readLadderAnchor(body.sequence);
          return Response.json(result, { status: result.ok ? 200 : 400 });
        }
        if (op === "falcon-cover") {
          const {
            buildLadderFalconCover,
            isLadderFalconAuthMode,
            ladderFalconCoverMessage,
            LADDER_FALCON_COVER_SCHEMA,
            FALCON_HONESTY,
          } = await import("@/lib/qvitrn/ladder-falcon");
          const { OPERATOR_ID, TOPIC_ID } = await import("@/lib/qvitrn/constants");
          const mode = String(body.mode ?? "falcon-512");
          if (!isLadderFalconAuthMode(mode)) {
            return Response.json({ ok: false, detail: "mode must be falcon-512 or falcon-1024." }, { status: 400 });
          }
          const purpose = String(body.purpose ?? "ladder-falcon-cover").slice(0, 160);
          const messageHex = typeof body.messageHex === "string" ? body.messageHex : "";
          const { fromHex } = await import("@/lib/qvitrn/bytes");
          const message = messageHex ? fromHex(messageHex) : ladderFalconCoverMessage(purpose);
          const cover = await buildLadderFalconCover({ mode, message, purpose });
          const opHex = (process.env.HEDERA_OPERATOR_KEY ?? "").replace(/^0x/, "").trim();
          if (!opHex) {
            return Response.json({
              ok: true,
              anchored: false,
              ...cover,
              schema: LADDER_FALCON_COVER_SCHEMA,
              honesty: FALCON_HONESTY,
              detail: "Falcon ladder cover built (ephemeral desk key). Operator key missing — not anchored.",
            });
          }
          const sdk = await import("@hiero-ledger/sdk");
          const client = sdk.Client.forTestnet();
          client.setOperator(
            sdk.AccountId.fromString(process.env.HEDERA_OPERATOR_ID || OPERATOR_ID),
            sdk.PrivateKey.fromStringECDSA(opHex),
          );
          client.setDefaultMaxTransactionFee(new sdk.Hbar(10));
          const note = {
            v: LADDER_FALCON_COVER_SCHEMA,
            page: "ladder",
            authMode: mode,
            level: cover.level,
            purpose,
            falconRoot: cover.falconRoot,
            messageSha384: cover.messageSha384,
            pkBytes: cover.pkBytes,
            sigBytes: cover.sigBytes,
            honesty: "round3-falcon-padded-ladder-cover-not-fips206",
            label: "tested (desk-held ephemeral falcon key; sk not returned)",
          };
          const submit = await new sdk.TopicMessageSubmitTransaction()
            .setTopicId(TOPIC_ID)
            .setMessage(JSON.stringify(note))
            .execute(client);
          const receipt = await submit.getReceipt(client);
          client.close();
          return Response.json({
            ok: true,
            anchored: true,
            ...cover,
            schema: LADDER_FALCON_COVER_SCHEMA,
            topicSequence: receipt.topicSequenceNumber ? receipt.topicSequenceNumber.toString() : null,
            topicTx: submit.transactionId.toString(),
            honesty: FALCON_HONESTY,
            detail: "Falcon ladder auth cover anchored. Additive; threshold-mldsa default unchanged.",
          });
        }
        return Response.json(
          { ok: false, detail: "op is preview, register, message, release, verify, or falcon-cover." },
          { status: 400 },
        );
      },
    },
  },
});
