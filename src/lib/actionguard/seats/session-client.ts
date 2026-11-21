import { asChain } from "./ids.mjs";

/** Ask the server for a short-lived write session cookie for one chain. */
export async function ensureRailSession(seatOrChain: string, deskId = "") {
  const chain = asChain(seatOrChain);
  if (!chain) return { ok: false, detail: "Pick a seat first." };
  const sent = await fetch("/api/rail/session", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ chain, seat: chain, deskId }),
  });
  const body = (await sent.json().catch(() => ({}))) as { ok?: boolean; detail?: string };
  if (!sent.ok || body.ok === false) return { ok: false, detail: body.detail || "No write session." };
  return { ok: true, detail: body.detail || "Write session ready." };
}

export type SeatRailResult = {
  ok: boolean;
  chain: string;
  kind?: string;
  seat?: string;
  digest?: string;
  detail: string;
  tx?: string;
  url?: string;
  dryRun?: boolean;
  applied?: string;
  target?: string;
  sequence?: string;
  topicId?: string;
};

async function postChain(chain: "midnight" | "hedera", input: Record<string, unknown>, live: boolean): Promise<SeatRailResult> {
  await ensureRailSession(chain, String(input.deskId || ""));
  const sent = await fetch(`/api/rail/${chain}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      ...input,
      chain,
      seat: chain === "midnight" ? "1" : "3",
      confirm: live ? "testnet-move" : undefined,
      dryRun: !live,
    }),
  });
  const body = (await sent.json().catch(() => ({}))) as SeatRailResult;
  if (!body.detail) body.detail = "The rail did not answer.";
  body.chain = chain;
  return body;
}

export function submitMidnightAnchor(input: Record<string, unknown>, live = true) {
  return postChain("midnight", input, live);
}

export function submitHederaAnchor(input: Record<string, unknown>, live = true) {
  return postChain("hedera", input, live);
}

/**
 * Dispatch to exactly one chain. Never falls back to another.
 * Starknet (Person 2) is not served here: it has its own client and endpoint (/api/starknet/anchor).
 */
export function submitSeatAnchor(chain: "midnight" | "starknet" | "hedera", input: Record<string, unknown>, live = true): Promise<SeatRailResult> {
  if (chain === "midnight") return submitMidnightAnchor(input, live);
  if (chain === "starknet") return Promise.resolve({ ok: false, chain: "starknet", detail: "Starknet records go through /api/starknet/anchor from the Person 2 pages. Nothing was submitted." });
  return submitHederaAnchor(input, live);
}
