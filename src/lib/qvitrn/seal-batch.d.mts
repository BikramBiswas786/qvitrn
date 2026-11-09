export * from "../../../scripts/seal/seal-core.mjs";
export const PROOF_SCHEMA: "q-vitrn/seal-proof@1";
export type SealProof = { v: "q-vitrn/seal-proof@1"; topic: string; seq: number; index: number; n: number; length: number; leaf: string; path: string[] };
export function leafHasher(length: number): { update(b: Uint8Array): ReturnType<typeof leafHasher>; digest(): Uint8Array };
export function emptyCoverage(length: number, leaf: Uint8Array): string | null;
export function verifyInclusion(entry: Uint8Array, index: number, size: number, proof: Uint8Array[], root: Uint8Array): boolean;
export function proofFor(input: { topic: string; seq: number | string; entries: Uint8Array[]; index: number }): SealProof;
export function checkKeyAnnouncement(mirror: string, kfirst: number, klast: number, publicKey: Uint8Array): Promise<boolean>;
