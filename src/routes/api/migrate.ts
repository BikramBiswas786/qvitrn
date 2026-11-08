import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/migrate")({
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
        if (op === "message") {
          const { validateMigrateIntent, migrateCanonical, migrateMessageBytes } = await import("@/lib/qvitrn/migrate");
          const { toHex } = await import("@/lib/qvitrn/bytes");
          const check = validateMigrateIntent({
            oldAccountId: String(body.oldAccountId ?? ""),
            oldEcdsaPkHex: String(body.oldEcdsaPkHex ?? ""),
            newMlDsa65PkHex: String(body.newMlDsa65PkHex ?? ""),
            nonce: String(body.nonce ?? ""),
            boundAt: typeof body.boundAt === "string" ? body.boundAt : undefined,
          });
          if (!check.ok) return Response.json(check, { status: 400 });
          return Response.json({
            ok: true,
            intent: check.intent,
            canonical: migrateCanonical(check.intent),
            messageHex: toHex(migrateMessageBytes(check.intent)),
            detail: "Sign messageHex with old ECDSA key (SHA-256 digest) and new ML-DSA-65 key.",
          });
        }
        if (op === "anchor") {
          const { validateMigrateIntent } = await import("@/lib/qvitrn/migrate");
          const { anchorMigration } = await import("@/lib/qvitrn/migrate.server");
          const check = validateMigrateIntent({
            oldAccountId: String(body.oldAccountId ?? ""),
            oldEcdsaPkHex: String(body.oldEcdsaPkHex ?? ""),
            newMlDsa65PkHex: String(body.newMlDsa65PkHex ?? ""),
            nonce: String(body.nonce ?? ""),
            boundAt: typeof body.boundAt === "string" ? body.boundAt : undefined,
          });
          if (!check.ok) return Response.json(check, { status: 400 });
          const result = await anchorMigration({
            // default mode ecdsa-mldsa65
            intent: check.intent,
            mlDsaSignatureHex: String(body.mlDsaSignatureHex ?? ""),
            ecdsaSignatureHex: String(body.ecdsaSignatureHex ?? ""),
            label: typeof body.label === "string" ? body.label : "desk-held test key",
          });
          return Response.json(result, { status: result.ok ? 200 : 400 });
        }
        if (op === "anchor-threshold") {
          const { anchorMigrationThreshold } = await import("@/lib/qvitrn/migrate.server");
          const result = await anchorMigrationThreshold({
            intent: body.intent as never,
            thresholdPkHex: String(body.thresholdPkHex ?? ""),
            thresholdSignatureHex: String(body.thresholdSignatureHex ?? ""),
            ecdsaSignatureHex: String(body.ecdsaSignatureHex ?? ""),
            active: Array.isArray(body.active) ? (body.active as number[]) : undefined,
            roundsRoot: body.roundsRoot ? String(body.roundsRoot) : undefined,
          });
          return Response.json({ ...result, mode: "threshold-2of3-mldsa65" }, { status: result.ok ? 200 : 400 });
        }
        if (op === "verify") {
          const { readMigration } = await import("@/lib/qvitrn/migrate.server");
          if (typeof body.sequence !== "string") {
            return Response.json({ ok: false, detail: "Need sequence." }, { status: 400 });
          }
          const result = await readMigration(body.sequence);
          return Response.json(result, { status: result.ok ? 200 : 400 });
        }
        return Response.json({ ok: false, detail: "op is message, anchor, or verify." }, { status: 400 });
      },
    },
  },
});
