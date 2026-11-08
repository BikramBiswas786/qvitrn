import { createFileRoute } from "@tanstack/react-router";
import { ML_DSA_65, TOPIC_ID } from "@/lib/qvitrn/constants";
import { SEGWIT_HONESTY, SEGWIT_NOTE_MAX, messageSha384, segwitAuthMessage } from "@/lib/qvitrn/segwit";
import { anchorSegwit, readHfsFile } from "@/lib/qvitrn/segwit.server";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

export const Route = createFileRoute("/api/segwit")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const file = new URL(request.url).searchParams.get("file");
        if (file) {
          const result = await readHfsFile(file);
          return json(result, result.ok ? 200 : 400);
        }
        return json({
          ok: true,
          topicId: TOPIC_ID,
          sigBytes: ML_DSA_65.signatureBytes,
          publicKeyBytes: ML_DSA_65.publicKeyBytes,
          noteMax: SEGWIT_NOTE_MAX,
          zk: false,
          da: "hcs-chunks",
          replacesTls: false,
          honesty: SEGWIT_HONESTY,
        });
      },
      POST: async ({ request }) => {
        let body: Record<string, unknown>;
        try {
          body = (await request.json()) as Record<string, unknown>;
        } catch {
          return json({ ok: false, detail: "Parse error." }, 400);
        }
        const message = String(body.message ?? "");
        const accountId = String(body.accountId ?? "");
        if (body.op === "auth") {
          return json({
            ok: true,
            auth: segwitAuthMessage(accountId, messageSha384(message)),
            honesty: SEGWIT_HONESTY,
          });
        }
        const result = await anchorSegwit({
          message,
          accountId,
          mldsaPkHex: String(body.mldsaPkHex ?? ""),
          mldsaSigHex: String(body.mldsaSigHex ?? ""),
          ecdsaSigHex: String(body.ecdsaSigHex ?? ""),
        });
        return json(result, result.ok ? 200 : 400);
      },
    },
  },
});
