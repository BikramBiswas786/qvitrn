/** Person 2 browser client. It can only reach /api/starknet/anchor. */
import { recordOnStarknet, type StarknetRecordResult } from "./client";

export type StarknetRailResult = StarknetRecordResult & { chain: "starknet" };

/** Sign the digest in this browser with ML-DSA-65, then ask the Starknet endpoint to verify and record it. */
export async function anchorOnStarknet(input: { kind: string; label: string; digest: string; deskId?: string }, live = true): Promise<StarknetRailResult> {
  const body = await recordOnStarknet({ digest: input.digest, label: input.label, deskId: input.deskId, live });
  return { ...body, chain: "starknet" };
}
