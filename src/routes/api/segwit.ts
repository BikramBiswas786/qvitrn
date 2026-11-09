import { createFileRoute } from "@tanstack/react-router";
import { ML_DSA_65, TOPIC_ID } from "@/lib/qvitrn/constants";
import { SEGWIT_HONESTY, SEGWIT_LIMITS, SEGWIT_NOTE_MAX, messageSha384, segwitAuthMessage } from "@/lib/qvitrn/segwit";
import { anchorSegwit, readHfsFile, segwitPrecheck } from "@/lib/qvitrn/segwit.server";
import { clientIp, issueNonce, rateLimit } from "@/lib/qvitrn/rate-limit.server";

const HOUR = 60 * 60 * 1000;

function json(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
}

export const Route = createFileRoute("/api/segwit")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const file = new URL(request.url).searchParams.get("file");
        if (file) {
          const limited = await rateLimit("segwit-file", clientIp(request), SEGWIT_LIMITS.fileReadsPerIpPerHour, HOUR);
          if (!limited.ok) return json({ ok: false, detail: limited.detail }, 429, { "retry-after": String(limited.retryAfterSec) });
          const result = await readHfsFile(file);
          return json(result, result.ok ? 200 : 400);
        }
        return json({
          ok: true,
          topicId: TOPIC_ID,
          sigBytes: ML_DSA_65.signatureBytes,
          publicKeyBytes: ML_DSA_65.publicKeyBytes,
          noteMax: SEGWIT_NOTE_MAX,
          limits: SEGWIT_LIMITS,
          zk: false,
          da: "hcs-chunks",
          replacesTls: false,
          honesty: SEGWIT_HONESTY,
        });
      },
      POST: async ({ request }) => {
        const raw = await request.text();
        if (raw.length > 16384) return json({ ok: false, detail: "Request body is larger than 16 KiB." }, 413);
        let body: Record<string, unknown>;
        try {
          body = JSON.parse(raw) as Record<string, unknown>;
        } catch {
          return json({ ok: false, detail: "Parse error." }, 400);
        }
        const message = String(body.message ?? "");
        const accountId = String(body.accountId ?? "");
        if (message.length < 1 || message.length > SEGWIT_LIMITS.messageMaxChars) {
          return json({ ok: false, detail: `Message must be 1 to ${SEGWIT_LIMITS.messageMaxChars} characters.` }, 400);
        }
        if (!/^0\.0\.[1-9][0-9]{0,9}$/.test(accountId)) return json({ ok: false, detail: "Account id looks like 0.0.123." }, 400);
        const ip = clientIp(request);
        if (body.op === "auth") {
          const limited = await rateLimit("segwit-auth", ip, 20, HOUR);
          if (!limited.ok) return json({ ok: false, detail: limited.detail }, 429, { "retry-after": String(limited.retryAfterSec) });
          // Refuse here, before the page pays, if the write would be refused anyway.
          const pre = await segwitPrecheck(accountId);
          if (!pre.ok) return json({ ok: false, detail: pre.detail }, 429);
          const nonce = issueNonce("segwit", `${accountId}\n${messageSha384(message)}`, SEGWIT_LIMITS.nonceTtlMinutes * 60 * 1000);
          if (!nonce) return json({ ok: false, detail: "The desk cannot issue a nonce right now." }, 503);
          return json({
            ok: true,
            nonce,
            auth: segwitAuthMessage(accountId, messageSha384(message), nonce),
            expiresInSec: SEGWIT_LIMITS.nonceTtlMinutes * 60,
            honesty: SEGWIT_HONESTY,
          });
        }
        const limited = await rateLimit("segwit-write", ip, SEGWIT_LIMITS.writesPerIpPerHour, HOUR);
        if (!limited.ok) return json({ ok: false, detail: limited.detail }, 429, { "retry-after": String(limited.retryAfterSec) });
        const result = await anchorSegwit({
          message,
          accountId,
          mldsaPkHex: String(body.mldsaPkHex ?? ""),
          mldsaSigHex: String(body.mldsaSigHex ?? ""),
          ecdsaSigHex: String(body.ecdsaSigHex ?? ""),
          nonce: String(body.nonce ?? ""),
        });
        return json(result, result.ok ? 200 : 400);
      },
    },
  },
});
