/** Person 2 browser client. It can only reach /api/rail/starknet. */
import { submitStarknetAnchor, type SeatRailResult } from "@/lib/actionguard/seats/session-client";

export type StarknetRailResult = SeatRailResult & { chain: "starknet" };

export async function anchorOnStarknet(input: { kind: string; label: string; digest: string; deskId?: string }, live = true): Promise<StarknetRailResult> {
  const body = await submitStarknetAnchor({ action: "anchor", amount: 1, ...input }, live);
  return { ...body, chain: "starknet" };
}
