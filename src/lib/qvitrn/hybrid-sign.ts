import { slh_dsa_sha2_128f } from "@noble/post-quantum/slh-dsa.js";
import { sha384Hex } from "./hash";
import { fromHex, toHex, utf8 } from "./bytes";
import { ML_DSA_65 } from "./constants";
import { generateMlDsa65, signMlDsa65, verifyMlDsa65 } from "./mldsa";

/** Additive stamp/identity signing modes. Default mldsa65 keeps prior behavior. */
export type StampSignMode = "mldsa65" | "hybrid-mldsa65-slh128f" | "falcon-512" | "falcon-1024" | "hybrid-falcon512-slh128f" | "hybrid-falcon512-mldsa65";

export const STAMP_SIGN_MODES: { id: StampSignMode; label: string }[] = [
  { id: "mldsa65", label: "mldsa65 (default)" },
  { id: "hybrid-mldsa65-slh128f", label: "hybrid-mldsa65-slh128f (ML-DSA-65 + SLH-DSA-SHA2-128f)" },
  { id: "falcon-512", label: "falcon-512 (Round-3 Falcon-padded — NOT FIPS 206 FN-DSA)" },
  { id: "falcon-1024", label: "falcon-1024 (Round-3 Falcon-padded — NOT FIPS 206 FN-DSA)" },
  { id: "hybrid-falcon512-slh128f", label: "hybrid-falcon512-slh128f (Falcon-512 ∧ SLH-DSA-128f)" },
  { id: "hybrid-falcon512-mldsa65", label: "hybrid-falcon512-mldsa65 (Falcon-512 ∧ ML-DSA-65)" },
];

export const HYBRID_SIGN_HONESTY =
  "Additive hybrid signing mode: ML-DSA-65 AND SLH-DSA-SHA2-128f over the same message (HashSign-style dual assumption). Both must verify. Not a single composite algorithm. Desk PoC — SLH signatures are large; material uses hybrid packing. Default mode remains mldsa65-only.";

export const SLH_128F = {
  publicKeyBytes: 32,
  secretKeyBytes: 64,
  signatureBytes: 17088,
} as const;

export type HybridKeys = {
  mldsa: { publicKey: Uint8Array; secretKey: Uint8Array };
  slh: { publicKey: Uint8Array; secretKey: Uint8Array };
};

export function generateHybridKeys(): HybridKeys {
  const mldsa = generateMlDsa65();
  const slh = slh_dsa_sha2_128f.keygen();
  return {
    mldsa: { publicKey: mldsa.publicKey, secretKey: mldsa.secretKey },
    slh: { publicKey: slh.publicKey, secretKey: slh.secretKey },
  };
}

export type HybridSignature = {
  mode: "hybrid-mldsa65-slh128f";
  mldsaSig: Uint8Array;
  slhSig: Uint8Array;
};

export function signHybrid(message: Uint8Array, keys: HybridKeys): HybridSignature {
  const mldsaSig = signMlDsa65(message, keys.mldsa.secretKey);
  const slhSig = slh_dsa_sha2_128f.sign(message, keys.slh.secretKey);
  if (slhSig.length !== SLH_128F.signatureBytes) throw new Error("SLH-DSA-128f signature length wrong.");
  return { mode: "hybrid-mldsa65-slh128f", mldsaSig, slhSig };
}

export function verifyHybrid(input: {
  message: Uint8Array;
  mldsaPk: Uint8Array;
  slhPk: Uint8Array;
  mldsaSig: Uint8Array;
  slhSig: Uint8Array;
}): boolean {
  if (!verifyMlDsa65(input.mldsaSig, input.message, input.mldsaPk)) return false;
  if (input.slhPk.length !== SLH_128F.publicKeyBytes || input.slhSig.length !== SLH_128F.signatureBytes) return false;
  try {
    return slh_dsa_sha2_128f.verify(input.slhSig, input.message, input.slhPk);
  } catch {
    return false;
  }
}

/** SHA-384 root over both public keys and both signatures (for compact HCS notes). */
export function hybridRootHex(input: {
  mldsaPk: Uint8Array;
  slhPk: Uint8Array;
  mldsaSig: Uint8Array;
  slhSig: Uint8Array;
}): string {
  const cat = new Uint8Array(
    input.mldsaPk.length + input.slhPk.length + input.mldsaSig.length + input.slhSig.length,
  );
  let o = 0;
  cat.set(input.mldsaPk, o); o += input.mldsaPk.length;
  cat.set(input.slhPk, o); o += input.slhPk.length;
  cat.set(input.mldsaSig, o); o += input.mldsaSig.length;
  cat.set(input.slhSig, o);
  return sha384Hex(cat);
}

export const HYBRID_MATERIAL_MAGIC = "q-vitrn/material-hybrid@1\n";

/** Pack message + ML-DSA-65 pk/sig + SLH-128f pk/sig for HFS storage. */
export function packHybridMaterial(
  message: Uint8Array,
  mldsaPk: Uint8Array,
  mldsaSig: Uint8Array,
  slhPk: Uint8Array,
  slhSig: Uint8Array,
): Uint8Array {
  if (mldsaPk.length !== ML_DSA_65.publicKeyBytes || mldsaSig.length !== ML_DSA_65.signatureBytes) {
    throw new Error("Hybrid material needs ML-DSA-65 pk/sig.");
  }
  if (slhPk.length !== SLH_128F.publicKeyBytes || slhSig.length !== SLH_128F.signatureBytes) {
    throw new Error("Hybrid material needs SLH-DSA-SHA2-128f pk/sig.");
  }
  if (message.length > 65535) throw new Error("Signed message is too long to store.");
  const magic = utf8(HYBRID_MATERIAL_MAGIC);
  const out = new Uint8Array(
    magic.length + 2 + message.length + mldsaPk.length + mldsaSig.length + slhPk.length + slhSig.length,
  );
  out.set(magic, 0);
  new DataView(out.buffer).setUint16(magic.length, message.length);
  let offset = magic.length + 2;
  out.set(message, offset); offset += message.length;
  out.set(mldsaPk, offset); offset += mldsaPk.length;
  out.set(mldsaSig, offset); offset += mldsaSig.length;
  out.set(slhPk, offset); offset += slhPk.length;
  out.set(slhSig, offset);
  return out;
}

export function unpackHybridMaterial(bytes: Uint8Array): {
  message: Uint8Array;
  mldsaPk: Uint8Array;
  mldsaSig: Uint8Array;
  slhPk: Uint8Array;
  slhSig: Uint8Array;
} | null {
  const magic = utf8(HYBRID_MATERIAL_MAGIC);
  if (bytes.length < magic.length + 2) return null;
  for (let i = 0; i < magic.length; i += 1) if (bytes[i] !== magic[i]) return null;
  const messageLength = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint16(magic.length);
  const need =
    magic.length +
    2 +
    messageLength +
    ML_DSA_65.publicKeyBytes +
    ML_DSA_65.signatureBytes +
    SLH_128F.publicKeyBytes +
    SLH_128F.signatureBytes;
  if (messageLength > 65535 || bytes.length !== need) return null;
  let o = magic.length + 2;
  const message = bytes.slice(o, o + messageLength); o += messageLength;
  const mldsaPk = bytes.slice(o, o + ML_DSA_65.publicKeyBytes); o += ML_DSA_65.publicKeyBytes;
  const mldsaSig = bytes.slice(o, o + ML_DSA_65.signatureBytes); o += ML_DSA_65.signatureBytes;
  const slhPk = bytes.slice(o, o + SLH_128F.publicKeyBytes); o += SLH_128F.publicKeyBytes;
  const slhSig = bytes.slice(o);
  return { message, mldsaPk, mldsaSig, slhPk, slhSig };
}

export { toHex, fromHex };
