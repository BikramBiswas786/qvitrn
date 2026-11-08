import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/jobbatch")({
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
        if (op === "preview" || op === "settle") {
          const { settleJobbatch, previewJobbatch } = await import("@/lib/qvitrn/jobbatch.server");
          if (!Array.isArray(body.leaves)) {
            return Response.json({ ok: false, detail: "Need leaves[] of job intent hashes." }, { status: 400 });
          }
          const leaves = body.leaves.map(String);
          const workerAccountId = String(body.workerAccountId ?? "");
          const dataOwnerAccountId = String(body.dataOwnerAccountId ?? "");
          const gross = body.gross !== undefined ? Number(body.gross) : undefined;
          if (op === "preview") {
            const result = previewJobbatch({ leaves, workerAccountId, dataOwnerAccountId, gross });
            return Response.json(result, { status: result.ok ? 200 : 400 });
          }
          const result = await settleJobbatch({
            leaves,
            workerAccountId,
            dataOwnerAccountId,
            gross,
            execute: body.execute !== false && body.execute !== "false",
          });
          return Response.json(result, { status: result.ok ? 200 : 400 });
        }
        if (op === "proof") {
          const { inclusionProof } = await import("@/lib/qvitrn/jobbatch.server");
          if (!Array.isArray(body.leaves) || typeof body.leaf !== "string") {
            return Response.json({ ok: false, detail: "Need leaves[] and leaf." }, { status: 400 });
          }
          const result = inclusionProof({ leaves: body.leaves.map(String), leaf: body.leaf });
          return Response.json(result, { status: result.ok ? 200 : 400 });
        }
        if (op === "verify") {
          const { readJobbatch } = await import("@/lib/qvitrn/jobbatch.server");
          if (typeof body.sequence !== "string") {
            return Response.json({ ok: false, detail: "Need sequence." }, { status: 400 });
          }
          const result = await readJobbatch(body.sequence);
          return Response.json(result, { status: result.ok ? 200 : 400 });
        }
        if (op === "settle-stark") {
          const { settleStarkJobbatch } = await import("@/lib/qvitrn/jobbatch-stark.server");
          if (!Array.isArray(body.materials)) {
            return Response.json({ ok: false, detail: "Need materials[] of job receipt strings." }, { status: 400 });
          }
          const result = await settleStarkJobbatch({
            materials: body.materials.map(String),
            workerAccountId: String(body.workerAccountId ?? ""),
            dataOwnerAccountId: String(body.dataOwnerAccountId ?? ""),
            gross: body.gross !== undefined ? Number(body.gross) : undefined,
            receiptPath: String(body.receiptPath ?? ""),
            journalHex: typeof body.journalHex === "string" ? body.journalHex : undefined,
            imageIdHex: typeof body.imageIdHex === "string" ? body.imageIdHex : undefined,
            execute: body.execute !== false && body.execute !== "false",
          });
          return Response.json(result, { status: result.ok ? 200 : 400 });
        }
        if (op === "verify-stark") {
          const { readStarkJobbatch } = await import("@/lib/qvitrn/jobbatch-stark.server");
          if (typeof body.sequence !== "string") {
            return Response.json({ ok: false, detail: "Need sequence." }, { status: 400 });
          }
          const result = await readStarkJobbatch(body.sequence);
          return Response.json(result, { status: result.ok ? 200 : 400 });
        }
        if (op === "verify-mldsa") {
          const sequence = String(body.sequence ?? "");
          if (!/^[1-9][0-9]{0,9}$/.test(sequence)) {
            return Response.json({ ok: false, detail: "Need sequence." }, { status: 400 });
          }
          const { classifyMldsaBatchNote } = await import("@/lib/qvitrn/jobbatch-stark");
          const MIRROR = "https://testnet.mirrornode.hedera.com/api/v1";
          const TOPIC_ID = "0.0.11345042";
          try {
            const res = await fetch(`${MIRROR}/topics/${TOPIC_ID}/messages/${sequence}`, {
              headers: { Accept: "application/json", "User-Agent": "qvitrn-jobbatch-mldsa/1" },
            });
            if (!res.ok) return Response.json({ ok: false, detail: `Mirror HTTP ${res.status}` }, { status: 404 });
            const row = (await res.json()) as { sequence_number: number; message: string };
            const note = JSON.parse(Buffer.from(row.message, "base64").toString("utf8")) as Record<string, unknown>;
            if (note.v !== "q-vitrn/jobbatch-mldsa@1") {
              return Response.json({ ok: false, detail: "Not a jobbatch-mldsa note." }, { status: 400 });
            }
            const classified = classifyMldsaBatchNote(note, row.sequence_number);
            return Response.json({
              ok: true,
              sequence: row.sequence_number,
              note,
              ...classified,
            });
          } catch (err) {
            return Response.json({
              ok: false,
              detail: String(err instanceof Error ? err.message : err).slice(0, 200),
            }, { status: 400 });
          }
        }
        if (op === "settle-mldsa" || (op === "settle-stark" && body.mode === "stark-mldsa-verify")) {
          // Additive mode: ML-DSA-verify-in-guest STARK (alongside merkle-only + stark-digest).
          return Response.json({
            ok: false,
            detail: "Use scripts/jobbatch-mldsa-demo.mjs to prove+anchor; API settle-mldsa accepts a pre-verified receipt summary.",
            mode: "stark-mldsa-verify",
            hint: "POST with rootHex, journalHex, imageIdHex, n, level, pqSound:true after native verify.",
          }, { status: 501 });
        }
        return Response.json({ ok: false, detail: "op is preview, settle, proof, verify, settle-stark, settle-mldsa, verify-mldsa, or verify-stark. mode: merkle-only | stark-digest | stark-mldsa-verify." }, { status: 400 });
      },
    },
  },
});
