import { gateChainWrite, railJson, rawUnits, type RailBody } from "../guard.server";
import { asSeatId } from "../ids.mjs";
import { anchorStarknet } from "./anchor.server";

export async function handleStarknetRail(request: Request) {
  let body: RailBody;
  try { body = (await request.json()) as RailBody; } catch { return railJson({ ok: false, chain: "starknet", detail: "The request was not JSON." }, 400); }
  const gated = await gateChainWrite(request, "starknet", body);
  if (!gated.ok) return gated.response;
  const digest = String(body.digest || "").toLowerCase();
  if (!/^[0-9a-f]{64,96}$/.test(digest)) return railJson({ ok: false, chain: "starknet", detail: "The digest must be hex." }, 400);
  const kind = String(body.kind || "anchor").slice(0, 40);
  const label = String(body.label || kind).slice(0, 80);
  try {
    const result = await anchorStarknet({
      kind,
      seat: asSeatId("starknet"),
      digest,
      label,
      units: rawUnits(body.amount),
      live: gated.gate.live,
    });
    return railJson(result);
  } catch (error) {
    return railJson({ ok: false, chain: "starknet", kind, seat: "2", digest, detail: error instanceof Error ? error.message.slice(0, 220) : "The chain did not accept this." });
  }
}
