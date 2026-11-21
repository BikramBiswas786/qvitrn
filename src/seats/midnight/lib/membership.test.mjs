import test from "node:test";
import assert from "node:assert/strict";
import { buildTree, checkMembershipPack, hex, memberLeaf, memberNullifier, openMembership, pathFor, random32, rootFromPath } from "./membership.mjs";

test("a path rebuilds the root and the public result hides the index", async () => {
  const secret = random32();
  const nonce = random32();
  const leaf = await memberLeaf(secret, nonce);
  const leaves = [leaf, await memberLeaf(random32(), random32()), await memberLeaf(random32(), random32())];
  const tree = await buildTree(leaves);
  const path = await pathFor(tree, 0);
  assert.equal(hex(await rootFromPath(leaf, path)), hex(tree.root));
  const opened = await openMembership({ secret, nonce, index: 0, leaves, spent: new Set() });
  assert.equal(opened.ok, true);
  assert.equal(opened.root, hex(tree.root));
  assert.equal(opened.nullifier, hex(await memberNullifier(secret, nonce)));
  assert.equal("index" in opened, false);
  assert.notEqual(opened.nullifier, hex(leaf));
});

test("the same secret cannot prove twice, and a wrong index is refused", async () => {
  const secret = random32();
  const nonce = random32();
  const leaf = await memberLeaf(secret, nonce);
  const leaves = [leaf];
  const first = await openMembership({ secret, nonce, index: 0, leaves, spent: new Set() });
  if (!first.nullifier) throw new Error("missing nullifier");
  const second = await openMembership({ secret, nonce, index: 0, leaves, spent: new Set([first.nullifier]) });
  assert.equal(second.ok, false);
  assert.match(second.detail, /already spent/);
  const wrong = await openMembership({ secret, nonce, index: 1, leaves, spent: new Set() });
  assert.equal(wrong.ok, false);
});

test("a verifier pack rebuilds the root, and a flipped sibling does not", async () => {
  const secret = random32();
  const nonce = random32();
  const leaf = await memberLeaf(secret, nonce);
  const leaves = [leaf, await memberLeaf(random32(), random32())];
  const opened = await openMembership({ secret, nonce, index: 0, leaves, spent: new Set() });
  assert.equal(opened.ok, true);
  if (!opened.leaf || !opened.root || !opened.nullifier || !opened.path) throw new Error("missing pack");
  const pack = { leaf: opened.leaf, root: opened.root, nullifier: opened.nullifier, path: opened.path };
  const checked = await checkMembershipPack(pack, new Set());
  assert.equal(checked.ok, true);
  assert.equal(checked.chainChecked, false);
  assert.equal("index" in pack, false);
  const broken = { ...pack, path: pack.path.map((step, i) => (i === 0 ? { ...step, sibling: "00".repeat(32) } : step)) };
  const failed = await checkMembershipPack(broken, new Set());
  assert.equal(failed.ok, false);
  assert.equal(failed.pathOk, false);
  const spent = await checkMembershipPack(pack, new Set([opened.nullifier]));
  assert.equal(spent.pathOk, true);
  assert.equal(spent.alreadySpent, true);
});
