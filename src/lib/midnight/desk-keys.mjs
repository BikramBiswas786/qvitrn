/**
 * Persistent Midnight desk signing pair: ML-DSA-87 (FIPS 204) and SLH-DSA-SHA2-256f (FIPS 205).
 * Both sign the same bytes: the sign domain and the 32-byte statement. Verify uses only the desk's
 * own public keys. A caller cannot pass keys in. Midnight only.
 */
import { ml_dsa87 } from "@noble/post-quantum/ml-dsa.js";
import { slh_dsa_sha2_256f } from "@noble/post-quantum/slh-dsa.js";
import { midnightSignBytes, sha256Hex, sha384Hex } from "./desk-statement.mjs";

/** @param {Uint8Array} bytes */
export function b64(bytes) {
  return Buffer.from(bytes).toString("base64");
}

/** @param {unknown} text */
function unb64(text) {
  if (typeof text !== "string" || !/^[A-Za-z0-9+/]+={0,2}$/.test(text)) return null;
  return new Uint8Array(Buffer.from(text, "base64"));
}

/**
 * @param {{ mlDsa: Uint8Array, slhDsa: Uint8Array }} seeds
 */
export function midnightDeskKeys(seeds) {
  const dsa = ml_dsa87.keygen(seeds.mlDsa);
  const slh = slh_dsa_sha2_256f.keygen(seeds.slhDsa);
  return { dsa, slh };
}

/** Public half only. Safe to publish. */
/** @param {ReturnType<typeof midnightDeskKeys>} keys */
export function midnightPublicKeys(keys) {
  return {
    mlDsa87: { algorithm: "ML-DSA-87", standard: "FIPS 204", publicKey: b64(keys.dsa.publicKey), fingerprint: sha256Hex(keys.dsa.publicKey) },
    slhDsa: { algorithm: "SLH-DSA-SHA2-256f", standard: "FIPS 205", publicKey: b64(keys.slh.publicKey), fingerprint: sha256Hex(keys.slh.publicKey) },
  };
}

/**
 * Sign a statement with both algorithms. Throws if either half does not verify right away.
 * @param {ReturnType<typeof midnightDeskKeys>} keys
 * @param {string} statement
 */
export function signMidnightStatement(keys, statement) {
  const bytes = midnightSignBytes(statement);
  const mlSig = ml_dsa87.sign(bytes, keys.dsa.secretKey);
  const slhSig = slh_dsa_sha2_256f.sign(bytes, keys.slh.secretKey);
  if (!ml_dsa87.verify(mlSig, bytes, keys.dsa.publicKey) || !slh_dsa_sha2_256f.verify(slhSig, bytes, keys.slh.publicKey)) {
    throw new Error("The Midnight desk pair did not verify its own signature. Nothing was sent.");
  }
  return {
    signatures: { mlDsa87: b64(mlSig), slhDsa: b64(slhSig) },
    pq: {
      mlDsa87: { key: sha256Hex(keys.dsa.publicKey), sig: sha384Hex(mlSig) },
      slhDsa: { key: sha256Hex(keys.slh.publicKey), sig: sha384Hex(slhSig) },
    },
  };
}

/**
 * Verify both signatures over the statement under the desk's own public keys.
 * Keys in the request are ignored. Both halves must pass. Optional `pq` digests (from the on-chain
 * payload) must match the signatures and the desk key fingerprints.
 * @param {{ dsa: { publicKey: Uint8Array }, slh: { publicKey: Uint8Array } }} expected
 * @param {string} statement
 * @param {{ mlDsa87?: unknown, slhDsa?: unknown }} signatures base64
 * @param {{ mlDsa87: { key: string, sig: string }, slhDsa: { key: string, sig: string } }} [pq]
 */
export function verifyMidnightStatement(expected, statement, signatures, pq) {
  let bytes;
  try { bytes = midnightSignBytes(statement); } catch (error) { return { ok: false, detail: error instanceof Error ? error.message : "Bad statement." }; }
  const ml = unb64(signatures?.mlDsa87);
  const slh = unb64(signatures?.slhDsa);
  if (!ml || !slh) return { ok: false, detail: "Both signatures are required. One signature is not enough." };
  let mlOk = false;
  let slhOk = false;
  try { mlOk = ml_dsa87.verify(ml, bytes, expected.dsa.publicKey) === true; } catch { mlOk = false; }
  try { slhOk = slh_dsa_sha2_256f.verify(slh, bytes, expected.slh.publicKey) === true; } catch { slhOk = false; }
  if (!mlOk || !slhOk) {
    return { ok: false, mlDsa87: mlOk, slhDsa: slhOk, detail: `Refused under the Midnight desk keys. ML-DSA-87 ${mlOk ? "ok" : "refused"}, SLH-DSA-SHA2-256f ${slhOk ? "ok" : "refused"}.` };
  }
  if (pq) {
    const same = pq.mlDsa87?.key === sha256Hex(expected.dsa.publicKey)
      && pq.slhDsa?.key === sha256Hex(expected.slh.publicKey)
      && pq.mlDsa87?.sig === sha384Hex(ml)
      && pq.slhDsa?.sig === sha384Hex(slh);
    if (!same) return { ok: false, mlDsa87: true, slhDsa: true, detail: "The signatures verify, but the on-chain digests name other keys or other signatures." };
  }
  return { ok: true, mlDsa87: true, slhDsa: true, detail: "Both signatures verify under the pinned Midnight desk keys." };
}
