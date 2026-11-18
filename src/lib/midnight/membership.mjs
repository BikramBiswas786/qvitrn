/**
 * Browser rehearsal of an anonymous membership proof.
 * SHA-256 Merkle tree, depth 8 (256 leaves). A leaf is a hash of a domain,
 * a secret, and a nonce. The public result is a root and a nullifier.
 * The leaf index and the secret are not in that result.
 *
 * This is not a Compact proof and not a deployed Preview circuit.
 * The published circuit is contracts/member-allowlist.compact.
 */

const DEPTH = 8;
const LEAVES = 1 << DEPTH;
const LEAF_DOMAIN = "qvitrn/member-leaf/v1";
const NULL_DOMAIN = "qvitrn/member-nullifier/v1";
const EMPTY_DOMAIN = "qvitrn/member-empty/v1";

/** @param {Uint8Array[]} parts */
function concat(parts) {
  const size = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

/** @param {string} value */
function text(value) {
  return new TextEncoder().encode(value);
}

/** @param {Uint8Array} bytes */
export async function sha256(bytes) {
  const copy = new Uint8Array(bytes);
  const digest = await crypto.subtle.digest("SHA-256", copy);
  return new Uint8Array(digest);
}

/** @param {Uint8Array} bytes */
export function hex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function random32() {
  const out = new Uint8Array(32);
  crypto.getRandomValues(out);
  return out;
}

/** @param {Uint8Array} secret @param {Uint8Array} nonce */
export async function memberLeaf(secret, nonce) {
  return sha256(concat([text(LEAF_DOMAIN), secret, nonce]));
}

/** @param {Uint8Array} secret @param {Uint8Array} nonce */
export async function memberNullifier(secret, nonce) {
  return sha256(concat([text(NULL_DOMAIN), secret, nonce]));
}

async function emptyLeaf() {
  return sha256(text(EMPTY_DOMAIN));
}

/** @param {Uint8Array[]} leaves */
export async function buildTree(leaves) {
  if (leaves.length > LEAVES) throw new Error("This rehearsal tree holds 256 leaves.");
  const empty = await emptyLeaf();
  let level = leaves.slice();
  while (level.length < LEAVES) level.push(empty);
  const levels = [level];
  while (levels[levels.length - 1].length > 1) {
    const prev = levels[levels.length - 1];
    const next = [];
    for (let i = 0; i < prev.length; i += 2) next.push(await sha256(concat([prev[i], prev[i + 1]])));
    levels.push(next);
  }
  return { levels, root: levels[levels.length - 1][0], empty };
}

/** @param {{ levels: Uint8Array[][] }} tree @param {number} index */
export async function pathFor(tree, index) {
  if (index < 0 || index >= LEAVES) throw new Error("Leaf index is outside this tree.");
  const path = [];
  let at = index;
  for (let depth = 0; depth < DEPTH; depth += 1) {
    const sibling = at ^ 1;
    path.push({ side: at % 2 === 0 ? "L" : "R", sibling: tree.levels[depth][sibling] });
    at = Math.floor(at / 2);
  }
  return path;
}

/** @param {Uint8Array} leaf @param {{ side: string, sibling: Uint8Array }[]} path */
export async function rootFromPath(leaf, path) {
  let acc = leaf;
  for (const step of path) {
    acc = step.side === "L" ? await sha256(concat([acc, step.sibling])) : await sha256(concat([step.sibling, acc]));
  }
  return acc;
}

/**
 * @param {{ secret: Uint8Array, nonce: Uint8Array, index: number, leaves: Uint8Array[], spent: Set<string> }} input
 */
export async function openMembership({ secret, nonce, index, leaves, spent }) {
  const leaf = await memberLeaf(secret, nonce);
  if (hex(leaves[index] || new Uint8Array()) !== hex(leaf)) {
    return { ok: false, detail: "This secret is not the leaf at that private index. Nothing was spent." };
  }
  const tree = await buildTree(leaves);
  const path = await pathFor(tree, index);
  const root = await rootFromPath(leaf, path);
  if (hex(root) !== hex(tree.root)) return { ok: false, detail: "The path did not rebuild the root." };
  const nullifier = await memberNullifier(secret, nonce);
  const id = hex(nullifier);
  if (spent.has(id)) return { ok: false, detail: "This nullifier is already spent. The same secret cannot prove again.", root: hex(tree.root), nullifier: id };
  return {
    ok: true,
    root: hex(tree.root),
    nullifier: id,
    depth: DEPTH,
    detail: "Membership held. The public result is the root and the nullifier. The leaf index is not in this result.",
  };
}

export const MEMBERSHIP = { depth: DEPTH, leaves: LEAVES, leafDomain: LEAF_DOMAIN, nullifierDomain: NULL_DOMAIN };
