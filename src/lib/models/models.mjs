// @ts-nocheck
/**
 * qv-models@1: four ways to seal and check, picked per browser. The pick is a preference, never a secret.
 *   classic: the original seal. One ML-DSA-65 signature over a Merkle root, pinned on the Hedera ledger,
 *            checked from a public mirror. Anyone can check it without trusting this site.
 *   new:     a category-5 pair (ML-DSA-87 + SLH-DSA-SHA2-256f) over the same digest, checked against a
 *            trust root the file does not carry. No ledger.
 *   both:    two separate artifacts side by side. Each is checked on its own and each verdict is shown.
 *   hybrid:  one receipt. The category-5 pair signs the ledger reference of a classic seal, so the two are
 *            bound. It passes only if the ledger seal checks out on the mirror AND the pair checks out.
 */
import { ml_dsa87 } from "@noble/post-quantum/ml-dsa.js";
import { slh_dsa_sha2_256f } from "@noble/post-quantum/slh-dsa.js";
import { canonical } from "../continuity/envelope.mjs";
import { b64, createSigner, pinnedDual, unb64 } from "../trust/trust.mjs";
import { pinLabel } from "../trust/anchor.mjs";
import { MAIN_TOPIC } from "../../../scripts/seal/seal-core.mjs";

export { MAIN_TOPIC };

export const MODELS = /** @type {const} */ (["classic", "new", "both", "hybrid"]);
export const DEFAULT_MODEL = "classic";
export const MODEL_KEY = "qv-model@1";
export const CAT5_PURPOSE = "model-cat5";

/** @typedef {"classic" | "new" | "both" | "hybrid"} Model */

/** @param {unknown} value @returns {Model} */
export function asModel(value) {
  return typeof value === "string" && /** @type {readonly string[]} */ (MODELS).includes(value) ? /** @type {Model} */ (value) : DEFAULT_MODEL;
}

/** @param {{ getItem(key: string): string | null } | null | undefined} storage @returns {Model} */
export function readModel(storage) {
  try {
    return asModel(storage?.getItem(MODEL_KEY));
  } catch {
    return DEFAULT_MODEL;
  }
}

/**
 * Stores only the model name. Anything else is refused.
 * @param {{ setItem(key: string, value: string): void } | null | undefined} storage @param {unknown} model
 */
export function writeModel(storage, model) {
  const name = asModel(model);
  if (name !== model) return { ok: false, detail: "unknown model", model: name };
  try {
    storage?.setItem(MODEL_KEY, name);
  } catch {
    /* private mode: the choice lasts for this page only */
  }
  return { ok: true, model: name };
}

/** Fresh-install default stays Classic even after the visitor picks another model. */
export function modelStatusCopy(active) {
  const name = asModel(active);
  return {
    defaultLine: "Fresh-install default: Classic. This line does not change when you pick another model.",
    activeLine: `Active selection: ${name}.`,
  };
}

const te = new TextEncoder();
const isHex = (/** @type {unknown} */ v, /** @type {number} */ n) => typeof v === "string" && new RegExp(`^[0-9a-f]{${n}}$`).test(v);

/** @param {unknown} subject */
function cat5Bytes(subject) {
  return te.encode(`qv-cat5@1|${canonical(subject)}`);
}

/** A fresh category-5 signer whose keys are pinned in its own trust root. */
export function createCat5Signer() {
  return createSigner(CAT5_PURPOSE);
}

/**
 * @param {ReturnType<typeof createCat5Signer>} signer
 * @param {unknown} subject what is signed, e.g. { digest } or { classic }
 */
export function makeCat5(signer, subject) {
  const bytes = cat5Bytes(subject);
  return {
    type: "qv-cat5@1",
    subject,
    mlDsa87: { algorithm: "ML-DSA-87", publicKey: b64(signer.dsa.publicKey), value: b64(ml_dsa87.sign(bytes, signer.dsa.secretKey)) },
    slhDsa: { algorithm: "SLH-DSA-SHA2-256f", publicKey: b64(signer.slh.publicKey), value: b64(slh_dsa_sha2_256f.sign(bytes, signer.slh.secretKey)) },
  };
}

/**
 * Both signatures must verify over the subject. With `trust`, both keys must be pinned there; without it the pass
 * is labelled "self-consistent only", because the keys came with the file.
 * @param {unknown} pair @param {unknown} [trust] @param {unknown} [expectedSubject]
 */
export function verifyCat5(pair, trust, expectedSubject) {
  if (pair?.type !== "qv-cat5@1" || !pair.mlDsa87 || !pair.slhDsa) return { ok: false, detail: "not a category-5 pair", assurance: "none" };
  if (expectedSubject !== undefined && canonical(pair.subject) !== canonical(expectedSubject)) return { ok: false, detail: "the pair signs something else", assurance: "none" };
  if (pair.mlDsa87.algorithm !== "ML-DSA-87" || pair.slhDsa.algorithm !== "SLH-DSA-SHA2-256f") return { ok: false, detail: "algorithm refused", assurance: "none" };
  try {
    const bytes = cat5Bytes(pair.subject);
    if (!ml_dsa87.verify(unb64(pair.mlDsa87.value), bytes, unb64(pair.mlDsa87.publicKey))) return { ok: false, detail: "ML-DSA-87 signature refused", assurance: "none" };
    if (!slh_dsa_sha2_256f.verify(unb64(pair.slhDsa.value), bytes, unb64(pair.slhDsa.publicKey))) return { ok: false, detail: "SLH-DSA signature refused", assurance: "none" };
  } catch {
    return { ok: false, detail: "signature refused", assurance: "none" };
  }
  if (trust) {
    if (!pinnedDual(trust, CAT5_PURPOSE, pair)) return { ok: false, detail: "category-5 keys are not pinned in your trust root", assurance: "none" };
    const label = pinLabel(trust);
    const where = trust.ledger ? `a trust root announced on the ledger at ${trust.ledger.topic}#${trust.ledger.seq}` : "your trust root";
    return { ok: true, detail: `both category-5 signatures verify under keys pinned in ${where}`, assurance: label };
  }
  return { ok: true, detail: "both category-5 signatures verify; self-consistent only (no trust root given)", assurance: "self-consistent only" };
}

/**
 * The classic half: a reference to an ML-DSA-65 seal on the ledger. No signature is copied; the mirror is the source.
 * @param {{ sequence: string | number, root: string, keyId?: string, topic?: string }} seal
 */
export function classicRef(seal) {
  return {
    type: "qv-classic-ref@1",
    algorithm: "ML-DSA-65",
    ledger: { network: "hedera-testnet", topic: seal.topic ?? MAIN_TOPIC, sequence: String(seal.sequence) },
    root: seal.root,
    keyId: seal.keyId ?? null,
  };
}

/** @param {unknown} ref */
function refShapeOk(ref) {
  return ref?.type === "qv-classic-ref@1" && ref.algorithm === "ML-DSA-65" && /^[0-9]+$/.test(String(ref.ledger?.sequence ?? "")) && isHex(ref.root, 96);
}

/**
 * Check the classic half with a ledger checker (in the browser: the mirror verifier from /verify).
 * The checker must return { ok, root } for the sequence; the root must match the reference.
 * @param {unknown} ref @param {(ref: any) => Promise<{ ok: boolean, root?: string, detail?: string }>} checkClassic
 */
export async function verifyClassic(ref, checkClassic) {
  if (!refShapeOk(ref)) return { ok: false, detail: "not a classic ledger reference" };
  if (typeof checkClassic !== "function") return { ok: false, detail: "no ledger checker" };
  let seen;
  try {
    seen = await checkClassic(ref);
  } catch (error) {
    return { ok: false, detail: error instanceof Error ? error.message : "ledger check failed" };
  }
  if (!seen?.ok) return { ok: false, detail: seen?.detail ?? "the ledger seal did not verify" };
  if (seen.root !== ref.root) return { ok: false, detail: "the ledger seal has a different root" };
  return { ok: true, detail: `ML-DSA-65 seal at ${ref.ledger.topic}#${ref.ledger.sequence} verifies from the mirror` };
}

/**
 * One action, two halves, bound: the category-5 pair signs the classic ledger reference.
 * @param {unknown} ref from classicRef @param {ReturnType<typeof createCat5Signer>} [signer]
 */
export function makeHybrid(ref, signer = createCat5Signer()) {
  if (!refShapeOk(ref)) return { ok: false, detail: "a ledger-pinned classic seal is required" };
  const receipt = { type: "qv-hybrid@1", model: "hybrid", classic: ref, cat5: makeCat5(signer, { bind: "qv-hybrid@1", classic: ref }) };
  return { ok: true, receipt, trust: signer.trust };
}

/**
 * Passes only if both halves pass. Each half is reported.
 * @param {unknown} receipt @param {{ trust?: any, checkClassic: (ref: any) => Promise<{ ok: boolean, root?: string, detail?: string }> }} options
 */
export async function verifyHybrid(receipt, options) {
  if (receipt?.type !== "qv-hybrid@1" || !receipt.classic || !receipt.cat5) return { ok: false, classic: { ok: false, detail: "not a hybrid receipt" }, cat5: { ok: false, detail: "not a hybrid receipt", assurance: "none" }, detail: "not a hybrid receipt" };
  const classic = await verifyClassic(receipt.classic, options?.checkClassic);
  const cat5 = verifyCat5(receipt.cat5, options?.trust, { bind: "qv-hybrid@1", classic: receipt.classic });
  const ok = classic.ok && cat5.ok;
  const detail = ok ? "Hybrid passes: the ledger seal and the category-5 pair both check out." : `Hybrid fails: ${[!classic.ok ? `classic half: ${classic.detail}` : "", !cat5.ok ? `category-5 half: ${cat5.detail}` : ""].filter(Boolean).join("; ")}`;
  return { ok, classic, cat5, assurance: ok ? cat5.assurance : "none", detail };
}

/**
 * Check by model. classic needs `classic`; new needs `cat5`; both needs both artifacts (unbound, judged separately);
 * hybrid needs `receipt`.
 * @param {Model} model
 * @param {{ classic?: any, cat5?: any, receipt?: any, trust?: any, subject?: any, checkClassic?: any }} input
 */
export async function verifyByModel(model, input) {
  const name = asModel(model);
  if (name === "classic") {
    const classic = await verifyClassic(input.classic, input.checkClassic);
    return { model: name, ok: classic.ok, classic };
  }
  if (name === "new") {
    const cat5 = verifyCat5(input.cat5, input.trust, input.subject);
    return { model: name, ok: cat5.ok, cat5 };
  }
  if (name === "both") {
    const classic = await verifyClassic(input.classic, input.checkClassic);
    const cat5 = verifyCat5(input.cat5, input.trust, input.subject);
    return { model: name, ok: classic.ok && cat5.ok, classic, cat5, note: "Two separate artifacts. Each verdict stands on its own; they are not bound to each other." };
  }
  const hybrid = await verifyHybrid(input.receipt, { trust: input.trust, checkClassic: input.checkClassic });
  return { model: name, ...hybrid };
}
