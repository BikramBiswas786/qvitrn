/**
 * qv-trust-root@1
 * One trust root for every category-5 format. An owner key (ML-DSA-87 + SLH-DSA-SHA2-256f) signs a
 * list of pinned key fingerprints, each tied to one purpose. Verifiers take the trust root plus the
 * owner fingerprint they expect (shown in the UI, or announced on the witness topic) and refuse any
 * key that a file merely carries.
 */
import { sha384 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { ml_dsa87 } from "@noble/post-quantum/ml-dsa.js";
import { slh_dsa_sha2_256f } from "@noble/post-quantum/slh-dsa.js";

export const TRUST_TYPE = "qv-trust-root@1";
export const WITNESS_TOPIC = "0.0.11384804";
const te = new TextEncoder();

/** @param {Uint8Array} bytes */
export function b64(bytes) {
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text);
}

/** @param {string} text */
export function unb64(text) {
  const raw = atob(text);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

/** @param {Uint8Array | string} publicKey */
export function keyFingerprint(publicKey) {
  const bytes = typeof publicKey === "string" ? unb64(publicKey) : publicKey;
  return `sha384:${bytesToHex(sha384(bytes))}`;
}

/** @param {unknown} value @returns {string} */
function canonical(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => canonical(item)).join(",")}]`;
  const record = /** @type {Record<string, unknown>} */ (value);
  return `{${Object.keys(record).sort().map((key) => `${JSON.stringify(key)}:${canonical(record[key])}`).join(",")}}`;
}

/** @param {Record<string, unknown>} body */
function signedBytes(body) {
  return te.encode(`qv-trust-root@1|${bytesToHex(sha384(te.encode(canonical(body))))}`);
}

/**
 * @typedef {{ purpose: string, algorithm: string, fingerprint: string }} Pin
 * @typedef {{ type: string, label: string, seq: number, owner: { mlDsa87: string, slhDsa: string }, ownerFingerprint: string, pins: Pin[], signatures?: { mlDsa87: string, slhDsa: string } }} TrustRoot
 * @typedef {{ dsa: Uint8Array, slh: Uint8Array }} OwnerSecret
 * @typedef {{ root: TrustRoot, ownerFingerprint: string }} Trust
 */

/** @param {{ mlDsa87: string, slhDsa: string }} owner */
export function ownerFingerprintOf(owner) {
  return `sha384:${bytesToHex(sha384(te.encode(`${owner.mlDsa87}|${owner.slhDsa}`)))}`;
}

/** @param {TrustRoot} body @param {OwnerSecret} secret @returns {TrustRoot} */
function sign(body, secret) {
  const { signatures: _drop, ...unsigned } = body;
  const bytes = signedBytes(unsigned);
  return { ...unsigned, signatures: { mlDsa87: b64(ml_dsa87.sign(bytes, secret.dsa)), slhDsa: b64(slh_dsa_sha2_256f.sign(bytes, secret.slh)) } };
}

/**
 * @param {string} label
 * @param {{ purpose: string, algorithm: string, publicKey: Uint8Array | string }[]} [entries]
 */
export function createTrustRoot(label, entries = []) {
  const dsa = ml_dsa87.keygen();
  const slh = slh_dsa_sha2_256f.keygen();
  const owner = { mlDsa87: b64(dsa.publicKey), slhDsa: b64(slh.publicKey) };
  const ownerFingerprint = ownerFingerprintOf(owner);
  const pins = entries.map((entry) => ({ purpose: entry.purpose, algorithm: entry.algorithm, fingerprint: keyFingerprint(entry.publicKey) }));
  const secret = { dsa: dsa.secretKey, slh: slh.secretKey };
  const root = sign({ type: TRUST_TYPE, label, seq: 1, owner, ownerFingerprint, pins }, secret);
  return { root, secret, trust: { root, ownerFingerprint } };
}

/**
 * @param {TrustRoot} root @param {OwnerSecret} secret
 * @param {{ purpose: string, algorithm: string, publicKey: Uint8Array | string }[]} entries
 */
export function pinKeys(root, secret, entries) {
  const pins = [...root.pins, ...entries.map((entry) => ({ purpose: entry.purpose, algorithm: entry.algorithm, fingerprint: keyFingerprint(entry.publicKey) }))];
  return sign({ ...root, seq: root.seq + 1, pins }, secret);
}

/** @param {TrustRoot | null | undefined} root @param {string | null | undefined} expectedOwnerFingerprint */
export function verifyTrustRoot(root, expectedOwnerFingerprint) {
  if (!root || root.type !== TRUST_TYPE || !root.owner || !root.signatures || !Array.isArray(root.pins)) return { ok: false, detail: "trust root missing" };
  if (typeof expectedOwnerFingerprint !== "string" || expectedOwnerFingerprint.length < 16) return { ok: false, detail: "expected owner fingerprint missing" };
  if (ownerFingerprintOf(root.owner) !== root.ownerFingerprint || root.ownerFingerprint !== expectedOwnerFingerprint) {
    return { ok: false, detail: "trust root owner is not the expected owner" };
  }
  const { signatures, ...unsigned } = root;
  try {
    const bytes = signedBytes(unsigned);
    if (!ml_dsa87.verify(unb64(signatures.mlDsa87), bytes, unb64(root.owner.mlDsa87))) return { ok: false, detail: "trust root ML-DSA-87 did not verify" };
    if (!slh_dsa_sha2_256f.verify(unb64(signatures.slhDsa), bytes, unb64(root.owner.slhDsa))) return { ok: false, detail: "trust root SLH-DSA did not verify" };
  } catch {
    return { ok: false, detail: "trust root did not verify" };
  }
  return { ok: true, detail: "Trust root verified against the expected owner fingerprint." };
}

const verified = new WeakMap();

/**
 * True only when the trust root verifies against the expected owner and pins this key for this purpose.
 * @param {Trust | null | undefined} trust @param {string} purpose @param {Uint8Array | string | null | undefined} publicKey
 */
export function isPinned(trust, purpose, publicKey) {
  if (!trust?.root || !publicKey) return false;
  let ok = verified.get(trust.root);
  if (ok === undefined || ok.fp !== trust.ownerFingerprint) {
    ok = { fp: trust.ownerFingerprint, ok: verifyTrustRoot(trust.root, trust.ownerFingerprint).ok };
    verified.set(trust.root, ok);
  }
  if (!ok.ok) return false;
  let fingerprint;
  try {
    fingerprint = keyFingerprint(publicKey);
  } catch {
    return false;
  }
  return trust.root.pins.some((pin) => pin.purpose === purpose && pin.fingerprint === fingerprint);
}

/** Short form shown to people: first 16 hex characters of the owner fingerprint. @param {Trust | null | undefined} trust */
export function shortOwner(trust) {
  return trust?.ownerFingerprint ? trust.ownerFingerprint.slice(7, 23) : "none";
}

/**
 * A signer whose two category-5 keys are pinned in a fresh trust root under `${purpose}/ML-DSA-87`
 * and `${purpose}/SLH-DSA-SHA2-256f`. The verifier keeps `trust` (or its owner fingerprint) and
 * never takes keys from the file it checks.
 * @param {string} purpose
 */
export function createSigner(purpose) {
  const dsa = ml_dsa87.keygen();
  const slh = slh_dsa_sha2_256f.keygen();
  const made = createTrustRoot(purpose, [
    { purpose: `${purpose}/ML-DSA-87`, algorithm: "ML-DSA-87", publicKey: dsa.publicKey },
    { purpose: `${purpose}/SLH-DSA-SHA2-256f`, algorithm: "SLH-DSA-SHA2-256f", publicKey: slh.publicKey },
  ]);
  return { purpose, dsa, slh, trust: made.trust, ownerSecret: made.secret };
}

/**
 * Both carried public keys must be pinned for this purpose in the verifier's trust.
 * @param {Trust | null | undefined} trust @param {string} purpose
 * @param {{ mlDsa87?: { publicKey?: string }, slhDsa?: { publicKey?: string } } | null | undefined} signatures
 */
export function pinnedDual(trust, purpose, signatures) {
  return isPinned(trust, `${purpose}/ML-DSA-87`, signatures?.mlDsa87?.publicKey) && isPinned(trust, `${purpose}/SLH-DSA-SHA2-256f`, signatures?.slhDsa?.publicKey);
}

/** @type {Trust | null} */
let foreign = null;
/** A trust root that pins nothing of ours: used by rehearsals to show that unpinned keys are refused. */
/** @returns {Trust} */
export function foreignTrust() {
  if (!foreign) foreign = createTrustRoot("someone-else", []).trust;
  return foreign;
}
