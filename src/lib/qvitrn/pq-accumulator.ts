import { sha384Hex, sha384Text } from "./hash";
import { fromHex, toHex, utf8 } from "./bytes";

/**
 * Additive PQ-leaning membership accumulator (research prototype).
 * Uses SHA-384 Merkle inclusion (hash-based / SIS-flavored narrative), NOT a production Ajtai accumulator.
 * Modes: merkle-sha384 (default) | ajtai-sis-merkle (libQ DRAFT/RED cleartext Ajtai/SIS tree).
 */
export const ACCUMULATOR_SCHEMA = "q-vitrn/pq-accumulator@1";
export const ACCUMULATOR_HONESTY =
  "PQ accumulator membership prototype: SHA-384 Merkle set commitment with inclusion proofs. Hash-based assumptions (PQ-friendly). Not Enkom libQ Ajtai/SIS — research desk PoC only.";

export type AccumulatorMode = "merkle-sha384" | "ajtai-sis-merkle";

export const ACCUMULATOR_MODES: { id: AccumulatorMode; label: string }[] = [
  { id: "merkle-sha384", label: "merkle-sha384 (default — SHA-384 Merkle)" },
  { id: "ajtai-sis-merkle", label: "ajtai-sis-merkle (libQ Ajtai/SIS — DRAFT/RED, cleartext)" },
];

export const AJTAI_ACCUMULATOR_HONESTY =
  "libQ Ajtai/SIS Merkle accumulator (Enkom). DRAFT/RED/param-pending. Cleartext membership only — not ZK Stern. Academic desk PoC. Additive beside merkle-sha384.";

export function leafOf(memberHexOrText: string): string {
  const s = memberHexOrText.replace(/^0x/, "").toLowerCase();
  if (/^[0-9a-f]+$/.test(s) && s.length % 2 === 0) return sha384Hex(fromHex(s));
  return sha384Text(memberHexOrText);
}

/** Duplicate-odd Merkle fold over 48-byte SHA-384 leaves → root hex. */
export function foldMerkle384(leafHexes: string[]): string {
  if (leafHexes.length === 0) throw new Error("empty set");
  let layer = leafHexes.map((h) => fromHex(h.replace(/^0x/, "").toLowerCase()));
  for (const L of layer) if (L.length !== 48) throw new Error("leaf must be 48 bytes");
  while (layer.length > 1) {
    const next: Uint8Array[] = [];
    for (let i = 0; i < layer.length; i += 2) {
      const left = layer[i]!;
      const right = i + 1 < layer.length ? layer[i + 1]! : left;
      const cat = new Uint8Array(96);
      cat.set(left, 0);
      cat.set(right, 48);
      next.push(fromHex(sha384Hex(cat)));
    }
    layer = next;
  }
  return toHex(layer[0]!);
}

export type InclusionProof = {
  leafHex: string;
  index: number;
  siblings: string[]; // bottom-up
  rootHex: string;
};

export function proveInclusion(leafHexes: string[], index: number): InclusionProof {
  if (index < 0 || index >= leafHexes.length) throw new Error("index OOR");
  let layer = leafHexes.map((h) => h.replace(/^0x/, "").toLowerCase());
  let idx = index;
  const siblings: string[] = [];
  while (layer.length > 1) {
    const isRight = idx % 2 === 1;
    const pair = isRight ? idx - 1 : idx + 1;
    const sib = pair < layer.length ? layer[pair]! : layer[idx]!;
    siblings.push(sib);
    const next: string[] = [];
    for (let i = 0; i < layer.length; i += 2) {
      const left = layer[i]!;
      const right = i + 1 < layer.length ? layer[i + 1]! : left;
      const cat = new Uint8Array(96);
      cat.set(fromHex(left), 0);
      cat.set(fromHex(right), 48);
      next.push(sha384Hex(cat));
    }
    layer = next;
    idx = Math.floor(idx / 2);
  }
  return { leafHex: leafHexes[index]!.toLowerCase(), index, siblings, rootHex: layer[0]! };
}

export function verifyInclusion(proof: InclusionProof): boolean {
  let acc = fromHex(proof.leafHex);
  let idx = proof.index;
  for (const sibHex of proof.siblings) {
    const sib = fromHex(sibHex);
    const cat = new Uint8Array(96);
    if (idx % 2 === 0) {
      cat.set(acc, 0);
      cat.set(sib, 48);
    } else {
      cat.set(sib, 0);
      cat.set(acc, 48);
    }
    acc = fromHex(sha384Hex(cat));
    idx = Math.floor(idx / 2);
  }
  return toHex(acc) === proof.rootHex.toLowerCase();
}

export { utf8 };
