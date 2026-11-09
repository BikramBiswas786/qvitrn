/** The exact request a /seal payment authorizes. Shared by the browser and /api/seal. */
import { sha384Text } from "./hash";

export const SEAL_SERVICE = "seal";
export const SEAL_PRICE_QVUSD = 1;
/** SEAL-SPEC L3 allows 1 to 4,096 leaves; the witness of a big batch is written over several requests. */
export const SEAL_MAX_FILES = 4096;

export type SealRequest = { v: "q-vitrn/seal-request@1"; payer: string; alg: "ML-DSA-65"; n: number; bytes: number; root: string; key: string };

export function sealRequest(input: { payer: string; n: number; bytes: number; root: string; key: string }): SealRequest {
  return { v: "q-vitrn/seal-request@1", payer: input.payer, alg: "ML-DSA-65", n: input.n, bytes: input.bytes, root: input.root, key: input.key };
}

export function sealRequestHash(r: SealRequest): string {
  return sha384Text(JSON.stringify(r));
}
