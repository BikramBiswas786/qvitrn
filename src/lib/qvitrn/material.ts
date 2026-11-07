import { ML_DSA_65 } from "./constants";
import { utf8 } from "./bytes";

const MAGIC = utf8("q-vitrn/material@1\n");
const FILE_CHUNK = 4096;

export function packMaterial(message: Uint8Array, publicKey: Uint8Array, signature: Uint8Array): Uint8Array {
  if (publicKey.length !== ML_DSA_65.publicKeyBytes || signature.length !== ML_DSA_65.signatureBytes) {
    throw new Error("Material is not an ML-DSA-65 public key and signature.");
  }
  if (message.length > 65535) throw new Error("Signed message is too long to store.");
  const out = new Uint8Array(MAGIC.length + 2 + message.length + publicKey.length + signature.length);
  out.set(MAGIC, 0);
  new DataView(out.buffer).setUint16(MAGIC.length, message.length);
  let offset = MAGIC.length + 2;
  out.set(message, offset);
  offset += message.length;
  out.set(publicKey, offset);
  offset += publicKey.length;
  out.set(signature, offset);
  return out;
}

export function unpackMaterial(
  bytes: Uint8Array,
): { message: Uint8Array; publicKey: Uint8Array; signature: Uint8Array } | null {
  if (bytes.length < MAGIC.length + 2) return null;
  for (let i = 0; i < MAGIC.length; i += 1) {
    if (bytes[i] !== MAGIC[i]) return null;
  }
  const messageLength = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint16(MAGIC.length);
  const start = MAGIC.length + 2;
  const end = start + messageLength + ML_DSA_65.publicKeyBytes + ML_DSA_65.signatureBytes;
  if (messageLength > 65535 || bytes.length !== end) return null;
  return {
    message: bytes.slice(start, start + messageLength),
    publicKey: bytes.slice(start + messageLength, start + messageLength + ML_DSA_65.publicKeyBytes),
    signature: bytes.slice(start + messageLength + ML_DSA_65.publicKeyBytes),
  };
}

export function materialChunks(bytes: Uint8Array): Uint8Array[] {
  const chunks: Uint8Array[] = [];
  for (let offset = 0; offset < bytes.length; offset += FILE_CHUNK) {
    chunks.push(bytes.subarray(offset, offset + FILE_CHUNK));
  }
  return chunks;
}
