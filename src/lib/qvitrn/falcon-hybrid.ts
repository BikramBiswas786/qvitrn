/**
 * Additive Falcon hybrid stamps: Falcon-padded AND (SLH-DSA-128f | ML-DSA-65).
 * Round-3 Falcon — NOT FIPS 206. Both legs must verify. Default mldsa65 unchanged.
 */
import { slh_dsa_sha2_128f } from "@noble/post-quantum/slh-dsa.js";
import { sha384Hex } from "./hash";
import { fromHex, toHex, utf8 } from "./bytes";
import { ML_DSA_65 } from "./constants";
import { generateMlDsa65, signMlDsa65, verifyMlDsa65 } from "./mldsa";
import { SLH_128F } from "./hybrid-sign";
import {
  FALCON_HONESTY,
  falconLevel,
  falconSizes,
  generateFalcon,
  signFalcon,
  verifyFalcon,
  type FalconStampMode,
} from "./falcon";

export type FalconHybridMode = "hybrid-falcon512-slh128f" | "hybrid-falcon512-mldsa65";

export const FALCON_HYBRID_MODES: { id: FalconHybridMode; label: string }[] = [
  { id: "hybrid-falcon512-slh128f", label: "hybrid-falcon512-slh128f (Falcon-512 ∧ SLH-DSA-128f)" },
  { id: "hybrid-falcon512-mldsa65", label: "hybrid-falcon512-mldsa65 (Falcon-512 ∧ ML-DSA-65)" },
];

export const FALCON_HYBRID_HONESTY =
  "Additive Falcon hybrid: Round-3 Falcon-padded-512 AND a second PQ signature (SLH-DSA-SHA2-128f or ML-DSA-65) over the same message. Both must verify (dual assumption). NOT FIPS 206 FN-DSA. Desk PoC — Falcon ephemeral; SLH/ML-DSA material digests on HCS. Default stamp mode remains mldsa65.";

export function isFalconHybridMode(mode: string): mode is FalconHybridMode {
  return mode === "hybrid-falcon512-slh128f" || mode === "hybrid-falcon512-mldsa65";
}

function falconModeOf(_mode: FalconHybridMode): FalconStampMode {
  return "falcon-512";
}

export async function buildFalconHybridCover(input: {
  mode: FalconHybridMode;
  message: Uint8Array;
  purpose?: string;
}): Promise<{
  mode: FalconHybridMode;
  falconRoot: string;
  hybridRoot: string;
  falconPkHex: string;
  falconSigHex: string;
  secondKind: "slh128f" | "mldsa65";
  secondPkHex: string;
  secondSigHex: string;
  messageSha384: string;
  honesty: string;
}> {
  const fMode = falconModeOf(input.mode);
  const sizes = falconSizes(fMode);
  const fKeys = await generateFalcon(fMode);
  const fSig = await signFalcon(fMode, input.message, fKeys.secretKey);
  const fOk = await verifyFalcon(fMode, input.message, fKeys.publicKey, fSig);
  if (!fOk) throw new Error("Falcon hybrid leg failed verify after sign.");
  if (fKeys.publicKey.length !== sizes.publicKeyBytes || fSig.length !== sizes.signatureBytes) {
    throw new Error("Falcon size mismatch in hybrid.");
  }

  let secondKind: "slh128f" | "mldsa65";
  let secondPk: Uint8Array;
  let secondSig: Uint8Array;

  if (input.mode === "hybrid-falcon512-slh128f") {
    const slh = slh_dsa_sha2_128f.keygen();
    const ss = slh_dsa_sha2_128f.sign(input.message, slh.secretKey);
    if (!slh_dsa_sha2_128f.verify(ss, input.message, slh.publicKey)) throw new Error("SLH leg failed");
    if (slh.publicKey.length !== SLH_128F.publicKeyBytes || ss.length !== SLH_128F.signatureBytes) {
      throw new Error("SLH size mismatch");
    }
    secondKind = "slh128f";
    secondPk = slh.publicKey;
    secondSig = ss;
  } else {
    const mldsa = generateMlDsa65();
    const ms = signMlDsa65(input.message, mldsa.secretKey);
    if (!verifyMlDsa65(ms, input.message, mldsa.publicKey)) throw new Error("ML-DSA leg failed");
    if (mldsa.publicKey.length !== ML_DSA_65.publicKeyBytes || ms.length !== ML_DSA_65.signatureBytes) {
      throw new Error("ML-DSA size mismatch");
    }
    secondKind = "mldsa65";
    secondPk = mldsa.publicKey;
    secondSig = ms;
  }

  const falconRoot = sha384Hex(
    (() => {
      const cat = new Uint8Array(fKeys.publicKey.length + fSig.length);
      cat.set(fKeys.publicKey, 0);
      cat.set(fSig, fKeys.publicKey.length);
      return cat;
    })(),
  );
  const hybridRoot = sha384Hex(
    (() => {
      const cat = new Uint8Array(
        fKeys.publicKey.length + secondPk.length + fSig.length + secondSig.length,
      );
      let o = 0;
      cat.set(fKeys.publicKey, o); o += fKeys.publicKey.length;
      cat.set(secondPk, o); o += secondPk.length;
      cat.set(fSig, o); o += fSig.length;
      cat.set(secondSig, o);
      return cat;
    })(),
  );

  return {
    mode: input.mode,
    falconRoot,
    hybridRoot,
    falconPkHex: toHex(fKeys.publicKey),
    falconSigHex: toHex(fSig),
    secondKind,
    secondPkHex: toHex(secondPk),
    secondSigHex: toHex(secondSig),
    messageSha384: sha384Hex(input.message),
    honesty: FALCON_HYBRID_HONESTY,
  };
}

export function falconHybridMessage(purpose: string): Uint8Array {
  return utf8(`q-vitrn/falcon-hybrid\n${purpose}\n${Date.now()}`);
}

export { FALCON_HONESTY, falconLevel, fromHex, toHex, utf8 };
