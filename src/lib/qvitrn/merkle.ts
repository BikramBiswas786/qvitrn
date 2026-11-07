import { sha384Text } from "./hash";

const LEAF = /^[0-9a-f]{96}$/;

export function merklePair(left: string, right: string): string {
  const [a, b] = left < right ? [left, right] : [right, left];
  return sha384Text(`q-vitrn/merkle@1\n${a}\n${b}`);
}

export function verifyMerkle(leaf: string, proof: string[], root: string): boolean {
  if (!LEAF.test(leaf) || !LEAF.test(root)) return false;
  if (!proof.every((item) => LEAF.test(item))) return false;
  let acc = leaf;
  for (const sibling of proof) acc = merklePair(acc, sibling);
  return acc === root;
}

export function buildMerkle(leaves: string[]):
  | { ok: true; root: string; ordered: { leaf: string; proof: string[] }[] }
  | { ok: false; detail: string } {
  if (leaves.length < 2 || leaves.length > 32) {
    return { ok: false, detail: "A rollup needs 2 to 32 leaves." };
  }
  if (!leaves.every((leaf) => LEAF.test(leaf))) {
    return { ok: false, detail: "Each leaf must be lowercase SHA-384 hex." };
  }
  if (new Set(leaves).size !== leaves.length) {
    return { ok: false, detail: "Leaves must be unique." };
  }
  const sorted = leaves.map((leaf, index) => ({ leaf, index })).sort((a, b) => (a.leaf < b.leaf ? -1 : 1));
  const proofs = leaves.map(() => [] as string[]);
  type Node = { hash: string; cover: number[] };
  let layer: Node[] = sorted.map((item) => ({ hash: item.leaf, cover: [item.index] }));
  while (layer.length > 1) {
    const next: Node[] = [];
    for (let i = 0; i < layer.length; i += 2) {
      const left = layer[i];
      const right = layer[i + 1];
      if (!right) {
        next.push(left);
        continue;
      }
      for (const index of left.cover) proofs[index].push(right.hash);
      for (const index of right.cover) proofs[index].push(left.hash);
      next.push({ hash: merklePair(left.hash, right.hash), cover: [...left.cover, ...right.cover] });
    }
    layer = next;
  }
  const root = layer[0].hash;
  const ordered = leaves.map((leaf, index) => ({ leaf, proof: proofs[index] }));
  if (!ordered.every((item) => verifyMerkle(item.leaf, item.proof, root))) {
    return { ok: false, detail: "The tree did not reproduce its root." };
  }
  return { ok: true, root, ordered };
}
