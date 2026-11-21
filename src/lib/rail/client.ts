import { submitSeatAnchor, type SeatRailResult } from "@/lib/actionguard/seats/session-client";
import { clearAllOpenDesks } from "@/lib/actionguard/seats/storage.mjs";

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
  dryRun?: boolean;
};

const KEY = "qvitrn-seat";

export function readStoredSeatId(): Seat["id"] | null {
  if (typeof localStorage === "undefined") return null;
  const id = localStorage.getItem(KEY);
  return SEATS.some((seat) => seat.id === id) ? (id as Seat["id"]) : null;
}

export function readSeat(): Seat {
  const id = readStoredSeatId();
  return SEATS.find((seat) => seat.id === id) ?? SEATS[0];
}

export function writeSeat(id: Seat["id"]) {
  try { clearAllOpenDesks(sessionStorage); } catch { /* private mode */ }
  localStorage.setItem(KEY, id);
  window.dispatchEvent(new Event("qvitrn-seat"));
}

export async function sha384Hex(text: string) {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest("SHA-384", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function postRail(input: { action: "anchor" | "swap"; kind: string; label: string; digest: string; amount?: number; live?: boolean }): Promise<RailResult> {
  const seat = readSeat();
  const body = await submitSeatAnchor(seat.chain, { ...input, kind: input.kind, label: input.label, digest: input.digest, amount: input.amount ?? 1 }, input.live !== false);
  return {
    ok: Boolean(body.ok),
    chain: seat.chain,
    kind: input.kind,
    seat: seat.id,
    digest: input.digest,
    detail: body.detail || "The rail did not answer.",
    tx: body.tx,
    url: body.url,
    dryRun: body.dryRun,
  };
}
