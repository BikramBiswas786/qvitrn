import { gateChainWrite, railJson, rawUnits, type RailBody } from "../guard.server";
import { asSeatId } from "../ids.mjs";
import { anchorHedera } from "./anchor.server";

export async function handleHederaRail(request: Request) {
  let body: RailBody;
  try { body = (await request.json()) as RailBody; } catch { return railJson({ ok: false, chain: "hedera", detail: "The request was not JSON." }, 400); }
  const gated = await gateChainWrite(request, "hedera", body);
  if (!gated.ok) return gated.response;
  const digest = String(body.digest || "").toLowerCase();
  if (!/^[0-9a-f]{64,96}$/.test(digest)) return railJson({ ok: false, chain: "hedera", detail: "The digest must be hex." }, 400);
  const kind = String(body.kind || "anchor").slice(0, 40);
  const label = String(body.label || kind).slice(0, 80);
  try {
    const result = await anchorHedera({
      kind,
      seat: asSeatId("hedera"),
      digest,
      label,
      units: rawUnits(body.amount),
      live: gated.gate.live,
    });
    return railJson(result);
  } catch (error) {
    return railJson({ ok: false, chain: "hedera", kind, seat: "3", digest, detail: error instanceof Error ? error.message.slice(0, 220) : "The chain did not accept this." });
  }
}
