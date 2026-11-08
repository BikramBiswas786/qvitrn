/** Additive Falcon auth cover for /ladder (Round-3 Falcon-padded — not FIPS 206). */
import {
  FALCON_HONESTY,
  falconLevel,
  falconRootHex,
  falconSizes,
  generateFalcon,
  signFalcon,
  verifyFalcon,
  toHex,
  type FalconStampMode,
} from "./falcon";
import { sha384Hex } from "./hash";
import { utf8 } from "./bytes";

export const LADDER_FALCON_COVER_SCHEMA = "q-vitrn/ladder-falcon-cover@1";

export type LadderFalconAuthMode = "falcon-512" | "falcon-1024";

export function isLadderFalconAuthMode(mode: string): mode is LadderFalconAuthMode {
  return mode === "falcon-512" || mode === "falcon-1024";
}

export async function buildLadderFalconCover(input: {
  mode: LadderFalconAuthMode;
  /** Canonical payment / cover message bytes */
  message: Uint8Array;
  purpose?: string;
}): Promise<{
  mode: LadderFalconAuthMode;
  level: number;
  falconRoot: string;
  publicKeyHex: string;
  signatureHex: string;
  messageSha384: string;
  pkBytes: number;
  sigBytes: number;
  honesty: string;
}> {
  const sizes = falconSizes(input.mode);
  const keys = await generateFalcon(input.mode);
  const signature = await signFalcon(input.mode, input.message, keys.secretKey);
  const ok = await verifyFalcon(input.mode, input.message, keys.publicKey, signature);
  if (!ok) throw new Error("Falcon ladder cover verify failed after sign.");
  return {
    mode: input.mode,
    level: falconLevel(input.mode),
    falconRoot: falconRootHex({ publicKey: keys.publicKey, signature }),
    publicKeyHex: toHex(keys.publicKey),
    signatureHex: toHex(signature),
    messageSha384: sha384Hex(input.message),
    pkBytes: sizes.publicKeyBytes,
    sigBytes: sizes.signatureBytes,
    honesty: FALCON_HONESTY,
  };
}

export function ladderFalconCoverMessage(purpose: string): Uint8Array {
  return utf8(`q-vitrn/ladder-falcon-cover\n${purpose}\n${Date.now()}`);
}

export { FALCON_HONESTY };
