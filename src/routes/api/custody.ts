import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/custody")({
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
        if (op === "build") {
          const { buildCustodyPack } = await import("@/lib/qvitrn/custody.server");
          const result = buildCustodyPack({
            assetAccountId: String(body.assetAccountId ?? ""),
            policy: (body.policy as Record<string, unknown>) ?? {},
            sequences: (body.sequences as { topicId: string; sequence: number; v?: string }[]) ?? [],
            schedules: body.schedules as { scheduleId: string; status?: string; tx?: string }[] | undefined,
            threshold: body.threshold as
              | { level: 65; t: number; n: number; pkHexPrefix: string; active: number[]; roundsRoot?: string }
              | undefined,
            label: typeof body.label === "string" ? body.label : undefined,
            tokenId: typeof body.tokenId === "string" ? body.tokenId : undefined,
          });
          return Response.json(result, { status: result.ok ? 200 : 400 });
        }
        if (op === "anchor") {
          const { buildCustodyPack, anchorCustodyPack } = await import("@/lib/qvitrn/custody.server");
          const built = buildCustodyPack({
            assetAccountId: String(body.assetAccountId ?? ""),
            policy: (body.policy as Record<string, unknown>) ?? {},
            sequences: (body.sequences as { topicId: string; sequence: number; v?: string }[]) ?? [],
            schedules: body.schedules as { scheduleId: string; status?: string; tx?: string }[] | undefined,
            threshold: body.threshold as
              | { level: 65; t: number; n: number; pkHexPrefix: string; active: number[]; roundsRoot?: string }
              | undefined,
            label: typeof body.label === "string" ? body.label : "desk-held test key",
          });
          if (!built.ok) return Response.json(built, { status: 400 });
          const anchored = await anchorCustodyPack({ pack: built.pack });
          return Response.json(
            anchored.ok ? { ...anchored, pack: built.pack } : anchored,
            { status: anchored.ok ? 200 : 400 },
          );
        }
        if (op === "verify-pack") {
          const { verifyCustodyPack } = await import("@/lib/qvitrn/custody.server");
          if (!body.pack || typeof body.pack !== "object") {
            return Response.json({ ok: false, detail: "Need pack object." }, { status: 400 });
          }
          const result = await verifyCustodyPack({
            pack: body.pack as import("@/lib/qvitrn/custody").CustodyPack,
            expectedRoot: typeof body.expectedRoot === "string" ? body.expectedRoot : undefined,
          });
          return Response.json(result, { status: result.ok ? 200 : 400 });
        }
        if (op === "verify") {
          const { readCustodyRoot } = await import("@/lib/qvitrn/custody.server");
          if (typeof body.sequence !== "string") {
            return Response.json({ ok: false, detail: "Need sequence." }, { status: 400 });
          }
          const topicId = typeof body.topicId === "string" ? body.topicId : undefined;
          const result = await readCustodyRoot(body.sequence, topicId);
          return Response.json(result, { status: result.ok ? 200 : 400 });
        }
        return Response.json({ ok: false, detail: "op is build, anchor, verify-pack, or verify." }, { status: 400 });
      },
    },
  },
});
