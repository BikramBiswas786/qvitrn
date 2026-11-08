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


export const JOBBATCH_MLDSA_SCHEMA = "q-vitrn/jobbatch-mldsa@1";

export const JOBBATCH_MLDSA_HONESTY =
  "RISC Zero guest verifies each ML-DSA-44 job receipt signature (KaspaKii/kaspa-pq-zk-bench MIT pattern), folds SHA-256 Merkle root, emits STARK receipt only — no Groth16. pqSound=true only without pairing compress. W11: a verified batch unlocks the ladder value-65 rung. Academic desk PoC.";

export type JobbatchMldsaAnchor = {
  v: typeof JOBBATCH_MLDSA_SCHEMA;
  rootHex: string;
  journalHex: string;
  imageIdHex: string;
  n: number;
  level: 44 | 65;
  workerAccountId: string;
  dataOwnerAccountId: string;
  workerAmount: number;
  dataOwnerAmount: number;
  tokenId: string;
  pqSound: true;
  scheme: "risc0-stark-mldsa44-batch" | "risc0-stark-mldsa65-batch";
  honesty: typeof JOBBATCH_MLDSA_HONESTY;
  unlocksLadderRung: "value-65";
};


/** Classify an on-topic jobbatch-mldsa note. Seq 95 is permanently DEV_MODE. */
export function classifyMldsaBatchNote(note: Record<string, unknown>, sequence?: string | number): {
  mode: "stark-mldsa-verify";
  devMode: boolean;
  pqSound: boolean;
  supersededBy: string | null;
  detail: string;
} {
  const seq = sequence != null ? String(sequence) : "";
  const flaggedDev = note.devMode === true || String(note.honesty ?? "").includes("dev-mode");
  const is95 = seq === "95";
  const devMode = is95 || flaggedDev;
  const supersededBy =
    is95 ? (typeof note.supersededBy === "string" ? note.supersededBy : "98") :
    typeof note.supersedesSequence === "string" ? null :
    null;
  return {
    mode: "stark-mldsa-verify",
    devMode,
    pqSound: note.pqSound === true && !devMode,
    supersededBy: is95 ? "98" : supersededBy,
    detail: devMode
      ? `DEV_MODE receipt${is95 ? " (seq 95)" : ""} — not a secure STARK. Prefer seq 98.`
      : "Real STARK ML-DSA-verify batch (no Groth16).",
  };
}
