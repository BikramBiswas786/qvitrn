/**
 * Midnight Preview writes for the Person 1 desk only.
 * This module must not import Starknet or Hedera signers.
 */
import { previewSelfTransfer } from "@/lib/midnight/preview-transfer.server";

export type MidnightAnchorInput = {
  kind: string;
  seat: string;
  digest: string;
  label: string;
  units: bigint;
  payload?: string;
  dustSnapshot?: string;
  live: boolean;
};

export type MidnightAnchorResult = {
  ok: boolean;
  chain: "midnight";
  kind: string;
  seat: string;
  digest: string;
  detail: string;
  tx?: string;
  url?: string;
  dryRun?: boolean;
  dustSnapshot?: string;
  applied?: string;
  target?: string;
};

export async function anchorMidnight(input: MidnightAnchorInput): Promise<MidnightAnchorResult> {
  const base = { chain: "midnight" as const, kind: input.kind, seat: input.seat, digest: input.digest };
  if (!input.live) {
    return {
      ...base,
      ok: true,
      dryRun: true,
      detail: `Dry run on Midnight Preview for ${input.label}. No contract was deployed. A live press deploys a contract whose state is the seal JSON (${input.payload?.length ?? 0} bytes).`,
    };
  }
  const moved = await previewSelfTransfer(input.units, input.dustSnapshot, input.payload);
  const extra = { dustSnapshot: moved.dustSnapshot, applied: moved.applied, target: moved.target };
  if (moved.ok && moved.hash) {
    return {
      ...base,
      ...extra,
      ok: true,
      tx: moved.hash,
      url: `https://midnight-preview.subscan.io/extrinsic/0x${moved.hash}`,
      detail: `${moved.detail} ${input.label}. Not mainnet.`,
    };
  }
  return {
    ...base,
    ...extra,
    ok: false,
    detail: `${moved.detail || "Transfer failed."} Nothing was submitted on another chain.`,
  };
}
