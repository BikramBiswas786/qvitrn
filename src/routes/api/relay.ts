import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/relay")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        let body: {
          op?: unknown;
          from?: unknown;
          to?: unknown;
          amount?: unknown;
          transactionHex?: unknown;
          scheduleId?: unknown;
          payer?: unknown;
        };
        try {
          body = (await request.json()) as typeof body;
        } catch {
          return Response.json({ ok: false, detail: "JSON body required." }, { status: 400 });
        }
        if (body.op === "prepare") {
          if (typeof body.from !== "string" || typeof body.to !== "string" || typeof body.amount !== "number") {
            return Response.json({ ok: false, detail: "Need from, to, and amount." }, { status: 400 });
          }
          const { prepareTransfer } = await import("@/lib/qvitrn/relay.server");
          const result = await prepareTransfer({ from: body.from, to: body.to, amount: body.amount });
          return Response.json(result, { status: result.ok ? 200 : 400 });
        }
        if (body.op === "submit") {
          if (typeof body.transactionHex !== "string") {
            return Response.json({ ok: false, detail: "Need transactionHex." }, { status: 400 });
          }
          const { submitSigned } = await import("@/lib/qvitrn/relay.server");
          const result = await submitSigned(body.transactionHex);
          return Response.json(result, { status: result.ok ? 200 : 400 });
        }
        if (body.op === "scheduleSignPrepare") {
          if (typeof body.scheduleId !== "string" || typeof body.payer !== "string") {
            return Response.json({ ok: false, detail: "Need scheduleId and payer." }, { status: 400 });
          }
          const { prepareScheduleSign } = await import("@/lib/qvitrn/relay.server");
          const result = await prepareScheduleSign({ scheduleId: body.scheduleId, payer: body.payer });
          return Response.json(result, { status: result.ok ? 200 : 400 });
        }
        if (body.op === "scheduleSignSubmit") {
          if (typeof body.transactionHex !== "string") {
            return Response.json({ ok: false, detail: "Need transactionHex." }, { status: 400 });
          }
          const { submitScheduleSign } = await import("@/lib/qvitrn/relay.server");
          const result = await submitScheduleSign(body.transactionHex);
          return Response.json(result, { status: result.ok ? 200 : 400 });
        }
        return Response.json(
          { ok: false, detail: "op is prepare, submit, scheduleSignPrepare, or scheduleSignSubmit." },
          { status: 400 },
        );
      },
    },
  },
});
