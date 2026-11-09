/** The exact request a /seal payment authorizes. Shared by the browser and /api/seal. */
import { sha384Text } from "./hash";

export const SEAL_SERVICE = "seal";
export const SEAL_PRICE_QVUSD = 1;
export const SEAL_MAX_FILES = 256;

export type SealRequest = { v: "q-vitrn/seal-request@1"; payer: string; profile: string; n: number; root: string; key: string };

export function sealRequest(input: { payer: string; profile: string; n: number; root: string; key: string }): SealRequest {
  return { v: "q-vitrn/seal-request@1", payer: input.payer, profile: input.profile, n: input.n, root: input.root, key: input.key };
}

export function sealRequestHash(r: SealRequest): string {
  return sha384Text(JSON.stringify(r));
}
