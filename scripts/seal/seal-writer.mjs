/**
 * Build the q-vitrn/seal@1 messages for one batch, the same way the seal desk writes them:
 * key frames (announced first), then signature and leaf-list frames on the witness topic, then one
 * commitment on the main topic. Used by owner-run CLI scripts and by tests with a fake mirror.
 */
import { sha384 } from "@noble/hashes/sha2.js";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { commitment, entry, fromHex, keyFrames, keyId, leafFrames, MATERIAL_TOPIC, merkleRoot, sigFrames, signedMessage, toHex } from "./seal-core.mjs";

/**
 * @param {{ leaves: { size: number, leaf: string }[], keys?: { publicKey: Uint8Array, secretKey: Uint8Array } }} input
 */
export function buildSeal(input) {
  const keys = input.keys ?? ml_dsa65.keygen();
  const entries = input.leaves.map((l) => entry(l.size, fromHex(l.leaf)));
  const rootBytes = merkleRoot(entries);
  const root = toHex(rootBytes);
  const n = entries.length;
  const bytes = input.leaves.reduce((t, l) => t + l.size, 0);
  const signature = ml_dsa65.sign(signedMessage({ root, n, bytes }), keys.secretKey);
  const key = keyFrames(keys.publicKey);
  const witness = [...sigFrames(rootBytes, signature), ...leafFrames(rootBytes, entries)];
  /** @param {{ kfirst: number, klast: number, first: number, last: number }} r */
  const commit = (r) => commitment({ root, n, bytes, topic: MATERIAL_TOPIC, first: r.first, last: r.last, key: keyId(keys.publicKey), kfirst: r.kfirst, klast: r.klast, sig: toHex(sha384(signature)) });
  return { keys, root, n, bytes, keyId: keyId(keys.publicKey), keyMessages: key, witnessMessages: witness, commit };
}
