import { gateChainWrite, railJson, rawUnits, type RailBody } from "../guard.server";
import { asSeatId } from "../ids.mjs";
import { anchorMidnight } from "./anchor.server";

export async function handleMidnightRail(request: Request) {
  let body: RailBody;
  try { body = (await request.json()) as RailBody; } catch { return railJson({ ok: false, chain: "midnight", detail: "The request was not JSON." }, 400); }
  const gated = await gateChainWrite(request, "midnight", body);
  if (!gated.ok) return gated.response;
  const digest = String(body.digest || "").toLowerCase();
  if (!/^[0-9a-f]{64,96}$/.test(digest)) return railJson({ ok: false, chain: "midnight", detail: "The digest must be hex." }, 400);
  const kind = String(body.kind || "anchor").slice(0, 40);
  const label = String(body.label || kind).slice(0, 80);
  try {
    const result = await anchorMidnight({
      kind,
      seat: asSeatId("midnight"),
      digest,
      label,
      units: rawUnits(body.amount),
      payload: body.payload,
      dustSnapshot: body.dustSnapshot,
      live: gated.gate.live,
    });
    return railJson(result, result.ok || result.dryRun ? 200 : 200);
  } catch (error) {
    return railJson({ ok: false, chain: "midnight", kind, seat: "1", digest, detail: error instanceof Error ? error.message.slice(0, 220) : "The chain did not accept this." });
  }
}
