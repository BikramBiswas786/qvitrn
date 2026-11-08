import { sha256 } from "@noble/hashes/sha2.js";
import { utf8, toHex, fromHex } from "./bytes";

export const JOBBATCH_STARK_SCHEMA = "q-vitrn/jobbatch-stark@1";

export const JOBBATCH_STARK_HONESTY =
  "RISC Zero zkVM STARK receipt over a SHA-256 Merkle fold of job receipt digests. No Groth16/BN254 compress. pqSound=true only for STARK-only receipts. Academic desk PoC — not production.";

/** SHA-256 hex of utf8 job receipt material → 32-byte leaf for the STARK guest. */
export function starkLeafOf(receiptMaterial: string): string {
  return toHex(sha256(utf8(receiptMaterial)));
}

export function starkLeavesOf(materials: string[]): string[] {
  return materials.map(starkLeafOf);
}

/** Independent host SHA-256 Merkle fold (duplicate-odd last leaf), matching the RISC Zero guest. */
export function foldSha256Merkle(leafHexes: string[]): string {
  let layer: Uint8Array[] = leafHexes.map((h) => fromHex(h.replace(/^0x/, "").toLowerCase()));
  for (const leaf of layer) {
    if (leaf.length !== 32) throw new Error("leaf must be 32 bytes");
  }
  while (layer.length > 1) {
    const next: Uint8Array[] = [];
    for (let i = 0; i < layer.length; i += 2) {
      const left = layer[i]!;
      const right = i + 1 < layer.length ? layer[i + 1]! : left;
      const cat = new Uint8Array(64);
      cat.set(left, 0);
      cat.set(right, 32);
      next.push(sha256(cat) as Uint8Array);
    }
    layer = next;
  }
  return toHex(layer[0]!);
}

export type JobbatchStarkAnchor = {
  v: typeof JOBBATCH_STARK_SCHEMA;
  rootHex: string;
  journalHex: string;
  imageIdHex: string;
  n: number;
  workerAccountId: string;
  dataOwnerAccountId: string;
  workerAmount: number;
  dataOwnerAmount: number;
  tokenId: string;
  pqSound: true;
  scheme: "risc0-stark-merkle-batch";
  honesty: typeof JOBBATCH_STARK_HONESTY;
};
