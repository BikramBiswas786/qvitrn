import { secp256k1 } from "@noble/curves/secp256k1.js";
import { keccak_256 } from "@noble/hashes/sha3.js";

export function transferAuthorizationMessage(accountId: string, grossMicroUsd: number, nonce: string): string {
  return `q-vitrn/transfer@1\n${accountId}\n${grossMicroUsd}\n${nonce}`;
}

function hexOf(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function bytesOf(hex: string): Uint8Array | null {
  const raw = hex.replace(/^0x/, "");
  if (raw.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(raw)) return null;
  const out = new Uint8Array(raw.length / 2);
  for (let i = 0; i < out.length; i += 1) out[i] = Number.parseInt(raw.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function concat(left: Uint8Array, right: Uint8Array): Uint8Array {
  const out = new Uint8Array(left.length + right.length);
  out.set(left, 0);
  out.set(right, left.length);
  return out;
}

export function personalSignHash(message: string): Uint8Array {
  const body = new TextEncoder().encode(message);
  const prefix = new TextEncoder().encode(`\u0019Ethereum Signed Message:\n${body.length}`);
  return keccak_256(concat(prefix, body));
}

export function recoverPersonalSign(message: string, signatureHex: string): string | null {
  const bytes = bytesOf(signatureHex);
  if (!bytes || bytes.length !== 65) return null;
  let bit = bytes[64] ?? 0;
  if (bit >= 27) bit -= 27;
  if (bit !== 0 && bit !== 1) return null;
  try {
    // Wallet personal_sign hex is compact r||s then v (27/28).
    // @noble/curves 1.9 recovers via Signature.fromCompact + addRecoveryBit.
    const sig = secp256k1.Signature.fromCompact(bytes.slice(0, 64)).addRecoveryBit(bit);
    const point = sig.recoverPublicKey(personalSignHash(message));
    const pub = point.toRawBytes(false);
    return `0x${hexOf(keccak_256(pub.slice(1)).slice(-20))}`;
  } catch {
    return null;
  }
}

export function addressFromCompressedKey(compressedHex: string): string | null {
  const bytes = bytesOf(compressedHex);
  if (!bytes || bytes.length !== 33) return null;
  try {
    const point = secp256k1.ProjectivePoint.fromHex(hexOf(bytes));
    const pub = point.toRawBytes(false);
    return `0x${hexOf(keccak_256(pub.slice(1)).slice(-20))}`;
  } catch {
    return null;
  }
}

/** Compressed secp256k1 public key (hex) behind a wallet personal_sign, or null. */
export function recoverPersonalSignPublicKey(message: string, signatureHex: string): string | null {
  const bytes = bytesOf(signatureHex);
  if (!bytes || bytes.length !== 65) return null;
  let bit = bytes[64] ?? 0;
  if (bit >= 27) bit -= 27;
  if (bit !== 0 && bit !== 1) return null;
  try {
    const sig = secp256k1.Signature.fromCompact(bytes.slice(0, 64)).addRecoveryBit(bit);
    return sig.recoverPublicKey(personalSignHash(message)).toHex(true);
  } catch {
    return null;
  }
}
