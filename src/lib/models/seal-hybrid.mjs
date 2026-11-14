/**
 * qv-hybrid@2: category-5 signing at seal time.
 *
 * Before the batch is signed, a category-5 pair (ML-DSA-87 + SLH-DSA-SHA2-256f) signs the list of file
 * leaves. The pair file and its trust-root file are then added to the batch as two more leaves, so the
 * one ML-DSA-65 signature and the ledger timestamp cover them too. A checker rebuilds everything from
 * the public mirror: the seal must verify, both extra leaves must be in it, the pair must sign exactly the
 * other leaves in order, and its keys must be pinned in the sealed trust root. No new ledger format: the
 * seal is an ordinary q-vitrn/seal@1 batch, and tools/verify.mjs still passes it.
 */
import { sha384 } from "@noble/hashes/sha2.js";
import { canonical } from "../continuity/envelope.mjs";
import { fileLeaf, MAIN_TOPIC, toHex, verifySeal } from "../../../scripts/seal/seal-core.mjs";
import { verifyTrustRoot } from "../trust/trust.mjs";
import { createCat5Signer, makeCat5, verifyCat5 } from "./models.mjs";

export const HYBRID_SEAL_TYPE = "qv-hybrid@2";
export const PAIR_FILE = "qv-cat5-pair.json";
export const TRUST_FILE = "qv-cat5-trust-root.json";
const te = new TextEncoder();
const td = new TextDecoder();

/** @param {any} value */
const bytesOf = (value) => te.encode(canonical(value));

/**
 * Sign the file leaves with a fresh category-5 pair and return the two extra leaves to add to the batch.
 * @param {{ size: number, leaf: string }[]} files the batch's own files, in batch order
 * @param {ReturnType<typeof createCat5Signer>} [signer]
 */
export function prepareSealHybrid(files, signer = createCat5Signer()) {
  if (!Array.isArray(files) || !files.length) throw new Error("a batch needs at least one file");
  for (const f of files) if (!/^[0-9a-f]{96}$/.test(f.leaf) || !(f.size > 0)) throw new Error("bad file leaf");
  const pair = makeCat5(signer, { bind: HYBRID_SEAL_TYPE, leaves: files.map((f) => f.leaf) });
  const pairBytes = bytesOf(pair);
  const trustBytes = bytesOf(signer.trust.root);
  const extra = [
    { name: PAIR_FILE, size: pairBytes.length, leaf: toHex(fileLeaf(pairBytes)) },
    { name: TRUST_FILE, size: trustBytes.length, leaf: toHex(fileLeaf(trustBytes)) },
  ];
  return { pair, trustRoot: signer.trust.root, pairBytes, trustBytes, extra, ownerFingerprint: signer.trust.ownerFingerprint };
}

/**
 * The receipt the user keeps. Carries the two sealed files as exact text so their leaves can be rebuilt.
 * @param {{ sequence: string | number, root: string, keyId?: string, topic?: string }} seal
 * @param {ReturnType<typeof prepareSealHybrid>} prepared
 */
export function hybridSealReceipt(seal, prepared) {
  return {
    type: HYBRID_SEAL_TYPE,
    model: "hybrid",
    seal: { network: "hedera-testnet", topic: seal.topic ?? MAIN_TOPIC, sequence: String(seal.sequence), root: seal.root, keyId: seal.keyId ?? null },
    pairFile: td.decode(prepared.pairBytes),
    trustFile: td.decode(prepared.trustBytes),
  };
}

/**
 * @param {any} receipt
 * @param {{ mirror?: string, fetchImpl?: any }} [options]
 */
export async function verifySealHybrid(receipt, options = {}) {
  const none = (/** @type {string} */ detail) => ({ ok: false, classic: { ok: false, detail }, cat5: { ok: false, detail, assurance: "none" }, assurance: "none", detail });
  if (receipt?.type !== HYBRID_SEAL_TYPE || !receipt.seal || typeof receipt.pairFile !== "string" || typeof receipt.trustFile !== "string") return none("not a qv-hybrid@2 receipt");
  /** @type {any} */
  let report;
  try {
    report = await verifySeal({ mirror: options.mirror ?? "https://testnet.mirrornode.hedera.com", seq: Number(receipt.seal.sequence), fetchImpl: options.fetchImpl });
  } catch (error) {
    const detail = error instanceof Error ? error.message : "the ledger seal did not verify";
    return { ...none(`classic half: ${detail}`), classic: { ok: false, detail } };
  }
  if (report.commitment.root !== receipt.seal.root) return { ...none("classic half: the ledger seal has a different root"), classic: { ok: false, detail: "the ledger seal has a different root" } };
  const classic = { ok: true, detail: `ML-DSA-65 seal at ${MAIN_TOPIC}#${receipt.seal.sequence} verifies from the mirror (${report.leaves.length} leaves)` };
  const fail = (/** @type {string} */ detail) => ({ ok: false, classic, cat5: { ok: false, detail, assurance: "none" }, assurance: "none", detail: `Hybrid fails: category-5 half: ${detail}` });
  const pairBytes = te.encode(receipt.pairFile);
  const trustBytes = te.encode(receipt.trustFile);
  const pairLeaf = toHex(fileLeaf(pairBytes));
  const trustLeaf = toHex(fileLeaf(trustBytes));
  const at = (/** @type {string} */ leaf, /** @type {number} */ size) => report.leaves.findIndex((/** @type {any} */ l) => l.leaf === leaf && l.length === size);
  const pi = at(pairLeaf, pairBytes.length);
  const ti = at(trustLeaf, trustBytes.length);
  if (pi < 0) return fail("the category-5 pair is not in the sealed batch");
  if (ti < 0) return fail("the trust root is not in the sealed batch");
  let pair, root;
  try {
    pair = JSON.parse(receipt.pairFile);
    root = JSON.parse(receipt.trustFile);
  } catch {
    return fail("the sealed files are not JSON");
  }
  if (canonical(pair) !== receipt.pairFile || canonical(root) !== receipt.trustFile) return fail("the sealed files are not in canonical form");
  const others = report.leaves.filter((/** @type {any} */ _l, /** @type {number} */ i) => i !== pi && i !== ti).map((/** @type {any} */ l) => l.leaf);
  const own = verifyTrustRoot(root, root?.ownerFingerprint);
  if (!own.ok) return fail(own.detail);
  const trust = { root, ownerFingerprint: root.ownerFingerprint, ledger: { topic: MAIN_TOPIC, seq: Number(receipt.seal.sequence), consensus: report.consensus, sealed: true } };
  const cat5 = verifyCat5(pair, trust, { bind: HYBRID_SEAL_TYPE, leaves: others });
  if (!cat5.ok) return fail(cat5.detail);
  const detail = `Hybrid passes: the ML-DSA-65 seal verifies from the mirror, and the category-5 pair and its trust root were sealed in the same batch (consensus ${report.consensus}), so the pair existed at seal time. The pair signs the other ${others.length} leaves in order. Seal key ${String(report.commitment.key).slice(0, 16)}…`;
  return { ok: true, classic, cat5: { ...cat5, detail: `${cat5.detail}; the trust root is sealed in the same batch` }, assurance: "ledger-pinned at seal time", detail, sealedAt: report.consensus, digest: toHex(sha384(pairBytes)) };
}
