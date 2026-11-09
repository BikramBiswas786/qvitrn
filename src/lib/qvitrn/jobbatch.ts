import { sha384Text } from "./hash";

export const JOBBATCH_SCHEMA = "q-vitrn/jobbatch@1";
export const JOB_SCHEMA_LEAF = "q-vitrn/job@1";

const LEAF = /^[0-9a-f]{96}$/;

/** Sorted-pair fold under the jobbatch domain (not q-vitrn/merkle@1). */
export function jobbatchPair(left: string, right: string): string {
  const [a, b] = left < right ? [left, right] : [right, left];
  return sha384Text(`${JOBBATCH_SCHEMA}\n${a}\n${b}`);
}

export function verifyJobbatchMerkle(leaf: string, proof: string[], root: string): boolean {
  if (!LEAF.test(leaf) || !LEAF.test(root)) return false;
  if (!proof.every((item) => LEAF.test(item))) return false;
  let acc = leaf;
  for (const sibling of proof) acc = jobbatchPair(acc, sibling);
  return acc === root;
}

export function buildJobbatchMerkle(leaves: string[]):
  | { ok: true; root: string; ordered: { leaf: string; proof: string[] }[] }
  | { ok: false; detail: string } {
  if (leaves.length < 2 || leaves.length > 32) {
    return { ok: false, detail: "A job batch needs 2 to 32 leaves." };
  }
  if (!leaves.every((leaf) => LEAF.test(leaf))) {
    return { ok: false, detail: "Each leaf must be lowercase SHA-384 hex (job intent hash)." };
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
      next.push({ hash: jobbatchPair(left.hash, right.hash), cover: [...left.cover, ...right.cover] });
    }
    layer = next;
  }
  const root = layer[0].hash;
  const ordered = leaves.map((leaf, index) => ({ leaf, proof: proofs[index] }));
  if (!ordered.every((item) => verifyJobbatchMerkle(item.leaf, item.proof, root))) {
    return { ok: false, detail: "The jobbatch tree did not reproduce its root." };
  }
  return { ok: true, root, ordered };
}

/** Integer 90/10 split for decimals-0 QVUSD. worker = floor(gross*9/10), owner = remainder. */
export function splitRoyalty90_10(gross: number):
  | { ok: true; gross: number; worker: number; dataOwner: number }
  | { ok: false; detail: string } {
  // Owner rule: no price above 2 QVUSD. A 90/10 split of 2 is 1 + 1 (decimals 0), so gross is 2.
  if (!Number.isInteger(gross) || gross < 2 || gross > 2) {
    return { ok: false, detail: "gross is 2 QVUSD (the 90/10 split of a decimals-0 token rounds to 1 for the worker and 1 for the data owner)." };
  }
  const worker = Math.floor((gross * 9) / 10);
  const dataOwner = gross - worker;
  return { ok: true, gross, worker, dataOwner };
}

export type JobbatchAnchor = {
  v: typeof JOBBATCH_SCHEMA;
  root: string;
  n: number;
  leaves: string[];
  workerAccountId: string;
  dataOwnerAccountId: string;
  workerAmount: number;
  dataOwnerAmount: number;
  tokenId: string;
  honesty: "merkle-batch-not-stark";
};
