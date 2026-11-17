export type RailChain = "midnight" | "starknet" | "hedera";

export type Seat = { id: "1" | "2" | "3"; name: string; chain: RailChain };

export const SEATS: Seat[] = [
  { id: "1", name: "Person 1", chain: "midnight" },
  { id: "2", name: "Person 2", chain: "starknet" },
  { id: "3", name: "Person 3", chain: "hedera" },
];

export type RailResult = {
  ok: boolean;
  chain: RailChain;
  kind: string;
  seat: string;
  digest: string;
  detail: string;
  tx?: string;
  url?: string;
};

const KEY = "qvitrn-seat";

export function readSeat(): Seat {
  if (typeof localStorage === "undefined") return SEATS[0];
  const id = localStorage.getItem(KEY);
  return SEATS.find((seat) => seat.id === id) ?? SEATS[0];
}

export function writeSeat(id: Seat["id"]) {
  localStorage.setItem(KEY, id);
  window.dispatchEvent(new Event("qvitrn-seat"));
}

export async function sha384Hex(text: string) {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest("SHA-384", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function postRail(input: { action: "anchor" | "swap"; kind: string; label: string; digest: string; amount?: number }): Promise<RailResult> {
  const seat = readSeat();
  const sent = await fetch("/api/rail", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...input, chain: seat.chain, seat: seat.id }),
  });
  const body = (await sent.json()) as RailResult;
  if (!body.detail) body.detail = "The rail did not answer.";
  return body;
}
