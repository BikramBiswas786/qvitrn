import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/job")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        let body: {
          op?: unknown;
          from?: unknown;
          jobHash?: unknown;
          sequence?: unknown;
          transactionHex?: unknown;
        };
        try {
          body = (await request.json()) as typeof body;
        } catch {
          return Response.json({ ok: false, detail: "JSON body required." }, { status: 400 });
        }
        if (body.op === "prepare") {
          if (typeof body.from !== "string") {
            return Response.json({ ok: false, detail: "Need from." }, { status: 400 });
          }
          const { prepareJobPayment } = await import("@/lib/qvitrn/job-record.server");
          const result = await prepareJobPayment({
            from: body.from,
            jobHash: typeof body.jobHash === "string" ? body.jobHash : undefined,
            sequence: typeof body.sequence === "string" ? body.sequence : undefined,
          });
          return Response.json(result, { status: result.ok ? 200 : 400 });
        }
        if (body.op === "submit") {
          if (typeof body.transactionHex !== "string") {
            return Response.json({ ok: false, detail: "Need transactionHex." }, { status: 400 });
          }
          const { submitJobPayment } = await import("@/lib/qvitrn/job-record.server");
          const result = await submitJobPayment(body.transactionHex);
          return Response.json(result, { status: result.ok ? 200 : 400 });
        }
        if (body.op === "status") {
          if (typeof body.sequence !== "string") {
            return Response.json({ ok: false, detail: "Need sequence." }, { status: 400 });
          }
          const { getJob } = await import("@/lib/qvitrn/job-record.server");
          const result = await getJob(body.sequence);
          return Response.json(result, { status: result.ok ? 200 : 400 });
        }
        return Response.json({ ok: false, detail: "op is prepare, submit, or status." }, { status: 400 });
      },
    },
  },
});
