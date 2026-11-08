import { ml_dsa44, ml_dsa65, ml_dsa87 } from "@noble/post-quantum/ml-dsa.js";
import { ML_DSA_44, ML_DSA_65 } from "./constants";


export function generateMlDsa44(): {
  seed: Uint8Array;
  publicKey: Uint8Array;
  secretKey: Uint8Array;
} {
  const seed = crypto.getRandomValues(new Uint8Array(ML_DSA_44.seedBytes));
  const keys = ml_dsa44.keygen(seed);
  return { seed, publicKey: keys.publicKey, secretKey: keys.secretKey };
}

export function signMlDsa44(message: Uint8Array, secretKey: Uint8Array): Uint8Array {
  if (secretKey.length !== ML_DSA_44.secretKeyBytes) {
    throw new Error("Secret key length is not ML-DSA-44.");
  }
  const signature = ml_dsa44.sign(message, secretKey, { extraEntropy: false });
  if (signature.length !== ML_DSA_44.signatureBytes) {
    throw new Error("Signature length is not ML-DSA-44.");
  }
  return signature;
}

export function generateMlDsa65(): {
  seed: Uint8Array;
  publicKey: Uint8Array;
  secretKey: Uint8Array;
} {
  const seed = crypto.getRandomValues(new Uint8Array(ML_DSA_65.seedBytes));
  const keys = ml_dsa65.keygen(seed);
  return { seed, publicKey: keys.publicKey, secretKey: keys.secretKey };
}

export function signMlDsa65(message: Uint8Array, secretKey: Uint8Array): Uint8Array {
  if (secretKey.length !== ML_DSA_65.secretKeyBytes) {
    throw new Error("Secret key length is not ML-DSA-65.");
  }
  const signature = ml_dsa65.sign(message, secretKey, { extraEntropy: false });
  if (signature.length !== ML_DSA_65.signatureBytes) {
    throw new Error("Signature length is not ML-DSA-65.");
  }
  return signature;
}

export function verifyMlDsa65(signature: Uint8Array, message: Uint8Array, publicKey: Uint8Array): boolean {
  if (publicKey.length !== ML_DSA_65.publicKeyBytes || signature.length !== ML_DSA_65.signatureBytes) {
    return false;
  }
  try {
    return ml_dsa65.verify(signature, message, publicKey);
  } catch {
    return false;
  }
}

export function verifyMlDsa44(signature: Uint8Array, message: Uint8Array, publicKey: Uint8Array): boolean {
  if (publicKey.length !== ML_DSA_44.publicKeyBytes || signature.length !== ML_DSA_44.signatureBytes) {
    return false;
  }
  try {
    return ml_dsa44.verify(signature, message, publicKey);
  } catch {
    return false;
  }
}

export function verifyMlDsa87(signature: Uint8Array, message: Uint8Array, publicKey: Uint8Array): boolean {
  if (publicKey.length !== 2592 || signature.length !== 4627) return false;
  try {
    return ml_dsa87.verify(signature, message, publicKey);
  } catch {
    return false;
  }
}
