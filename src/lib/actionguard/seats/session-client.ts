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

/**
 * Person 2 is not served here. Its client and session live in that seat.
 * This shared client never posts a Person 2 writer.
 */
export function submitPerson2Anchor(_input: Record<string, unknown>, _live = true): Promise<SeatRailResult> {
  return Promise.resolve({ ok: false, chain: "starknet", detail: "This chain's records go through its own seat and session. Nothing was submitted." });
}

/**
 * Hedera (Person 3) is not served here. Its session, client and endpoints live in src/lib/actionguard/seats/hedera.
 * This shared client never posts to a Hedera writer.
 */
export function submitHederaAnchor(_input: Record<string, unknown>, _live = true): Promise<SeatRailResult> {
  return Promise.resolve({ ok: false, chain: "hedera", detail: "Hedera records go through /api/rail/hedera from the Person 3 pages, with a Hedera session. Nothing was submitted." });
}

/** Dispatch to exactly one chain. Never falls back to another. Midnight Preview has its own client in its seat. */
export function submitSeatAnchor(chain: "starknet" | "hedera", input: Record<string, unknown>, live = true) {
  if (chain === "starknet") return submitPerson2Anchor(input, live);
  return submitHederaAnchor(input, live);
}
