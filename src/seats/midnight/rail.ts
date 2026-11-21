/** Person 1 browser client. It can only reach /api/rail/midnight. */
import { submitMidnightAnchor, type SeatRailResult } from "@/lib/actionguard/seats/session-client";

export type MidnightRailResult = SeatRailResult & { chain: "midnight" };

export async function anchorOnMidnight(input: { kind: string; label: string; digest: string; payload?: string; deskId?: string }, live = true): Promise<MidnightRailResult> {
  const body = await submitMidnightAnchor({ action: "anchor", amount: 1, ...input }, live);
  return { ...body, chain: "midnight" };
}
