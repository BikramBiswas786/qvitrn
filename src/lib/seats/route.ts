/**
 * Which seat a page belongs to comes from its address, never from storage.
 *  - "/" and every un-prefixed page: Person 3, Hedera testnet (the public face).
 *  - "/starknet" and "/starknet/*": Person 2, Starknet Sepolia.
 *  - "/midnight" and "/midnight/*": Person 1, Midnight Preview.
 *  - "/action-guard/desk/<chain>": that chain's repository desk.
 * A visitor with no seat in the address is on Hedera with the Classic model.
 */
export type SeatChain = "midnight" | "starknet" | "hedera";

export type SeatInfo = { id: "1" | "2" | "3"; name: string; chain: SeatChain; network: string; home: string };

export const SEAT_INFO: Record<SeatChain, SeatInfo> = {
  hedera: { id: "3", name: "Hedera testnet", chain: "hedera", network: "Hedera testnet", home: "/" },
  starknet: { id: "2", name: "Starknet Sepolia", chain: "starknet", network: "Starknet Sepolia", home: "/starknet" },
  midnight: { id: "1", name: "Midnight Preview", chain: "midnight", network: "Midnight Preview", home: "/midnight" },
};

/** Display order: the public face first. */
export const SEAT_ORDER: SeatChain[] = ["hedera", "starknet", "midnight"];

export function seatFromPath(pathname: string): SeatChain {
  const path = (pathname || "/").toLowerCase();
  if (/^\/midnight(\/|$)/.test(path)) return "midnight";
  if (/^\/starknet(\/|$)/.test(path)) return "starknet";
  const desk = /^\/action-guard\/desk\/(midnight|starknet|hedera)(\/|$)/.exec(path);
  if (desk) return desk[1] as SeatChain;
  return "hedera";
}

/** The address of `page` inside a seat. Hedera pages have no prefix. */
export function seatPath(chain: SeatChain, page = ""): string {
  const clean = page.replace(/^\/+/, "");
  if (chain === "hedera") return "/" + clean;
  return clean ? `/${chain}/${clean}` : `/${chain}`;
}
