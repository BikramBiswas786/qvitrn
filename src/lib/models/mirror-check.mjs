/**
 * The classic-half checker used by the pages: the same mirror-only verifier as /verify and tools/verify.mjs.
 * Reads only from the public Hedera testnet mirror; no Q-VITRN server is asked.
 */
import { verifySeal } from "../qvitrn/seal-batch.mjs";

export const DEFAULT_MIRROR = "https://testnet.mirrornode.hedera.com";

/** @param {string} [mirror] */
export function mirrorClassicCheck(mirror = DEFAULT_MIRROR) {
  /** @param {any} ref */
  return async (ref) => {
    try {
      const report = await verifySeal({ mirror, seq: Number(ref.ledger.sequence) });
      return { ok: report.ok === true, root: report.commitment?.root, keyId: report.commitment?.key, detail: report.steps?.at(-1) };
    } catch (error) {
      const e = /** @type {any} */ (error);
      return { ok: false, detail: e?.code && !String(e.message).startsWith(e.code) ? `${e.code}: ${e.message}` : e?.message ?? "mirror check failed" };
    }
  };
}

/** Look up a sealed root by sequence so a classic reference can be made from a sequence alone. @param {string | number} seq @param {string} [mirror] */
export async function classicFromSequence(seq, mirror = DEFAULT_MIRROR) {
  const seen = await mirrorClassicCheck(mirror)({ ledger: { sequence: String(seq) } });
  return seen.ok ? { ok: true, sequence: String(seq), root: seen.root, keyId: seen.keyId } : { ok: false, detail: seen.detail };
}
