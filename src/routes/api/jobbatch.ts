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
          // Accept a pre-verified receipt summary (native CLI verify already done on the desk).
          const rootHex = String(body.rootHex ?? "");
          const journalHex = String(body.journalHex ?? "").slice(0, 80);
          const imageIdHex = String(body.imageIdHex ?? "");
          const n = Number(body.n ?? body.batchSize ?? 0);
          const level = Number(body.level ?? 44);
          const pqSound = body.pqSound === true;
          const devMode = body.devMode === true;
          const scheme = String(body.scheme ?? "risc0-stark-mldsa44-batch");
          if (!/^[0-9a-f]{64}$/.test(rootHex) || !/^[0-9a-f]{64}$/.test(imageIdHex) || !Number.isInteger(n) || n < 1 || n > 8) {
            return Response.json({
              ok: false,
              detail: "Need rootHex+imageIdHex (64 hex), n in 1..8, after native verify.",
              mode: "stark-mldsa-verify",
            }, { status: 400 });
          }
          if (!pqSound && !devMode) {
            return Response.json({
              ok: false,
              detail: "Pass pqSound:true for real STARK, or label DEV with devMode:true.",
              mode: "stark-mldsa-verify",
            }, { status: 400 });
          }
          const opHex = (process.env.HEDERA_OPERATOR_KEY ?? "").replace(/^0x/, "").trim();
          if (!opHex) {
            return Response.json({ ok: false, detail: "Operator key not loaded." }, { status: 400 });
          }
          const { OPERATOR_ID, TOPIC_ID } = await import("@/lib/qvitrn/constants");
          const sdk = await import("@hiero-ledger/sdk");
          const client = sdk.Client.forTestnet();
          client.setOperator(
            sdk.AccountId.fromString(process.env.HEDERA_OPERATOR_ID || OPERATOR_ID),
            sdk.PrivateKey.fromStringECDSA(opHex),
          );
          client.setDefaultMaxTransactionFee(new sdk.Hbar(10));
          const note: Record<string, unknown> = {
            v: "q-vitrn/jobbatch-mldsa@1",
            rootHex,
            journalHex,
            imageIdHex,
            n,
            level,
            pqSound: pqSound && !devMode,
            scheme,
            mode: "stark-mldsa-verify",
            batchSize: n,
            unlocksLadderRung: "value-65",
            w11: true,
            devMode,
            honesty: devMode
              ? "risc0-dev-mode-logic-check-not-secure-proof"
              : "risc0-stark-mldsa44-batch-no-groth16",
            label: "tested (desk pre-verified summary via settle-mldsa)",
          };
          if (typeof body.supersedesSequence === "string") note.supersedesSequence = body.supersedesSequence;
          const submit = await new sdk.TopicMessageSubmitTransaction()
            .setTopicId(TOPIC_ID)
            .setMessage(JSON.stringify(note))
            .execute(client);
          const receipt = await submit.getReceipt(client);
          client.close();
          return Response.json({
            ok: true,
            mode: "stark-mldsa-verify",
            n,
            rootHex,
            pqSound: note.pqSound,
            devMode,
            topicSequence: receipt.topicSequenceNumber ? receipt.topicSequenceNumber.toString() : null,
            topicTx: submit.transactionId.toString(),
            detail: "Pre-verified ML-DSA batch STARK summary anchored. Prefer native CLI verify before calling.",
          });
        }
        return Response.json({ ok: false, detail: "op is preview, settle, proof, verify, settle-stark, settle-mldsa, verify-mldsa, or verify-stark. mode: merkle-only | stark-digest | stark-mldsa-verify." }, { status: 400 });
      },
    },
  },
});
