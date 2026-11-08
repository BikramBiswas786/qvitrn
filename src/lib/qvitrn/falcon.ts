import { loadFalcon } from "@qvitrn/falcon-wasm";
import { sha384Hex } from "./hash";
import { fromHex, toHex } from "./bytes";
import {
  FALCON_HONESTY,
  FALCON_STAMP_MODES,
  falconLevel,
  falconSizes,
  type FalconStampMode,
} from "./falcon-meta";

export type { FalconStampMode };
export {
  FALCON_HONESTY,
  FALCON_STAMP_MODES,
  falconLevel,
  falconSizes,
  fromHex,
  toHex,
};

let falconPromise: ReturnType<typeof loadFalcon> | null = null;

export function getFalcon() {
  if (!falconPromise) falconPromise = loadFalcon();
  return falconPromise;
}

export async function generateFalcon(mode: FalconStampMode) {
  const f = await getFalcon();
  f.useSystemRng();
  return f.keygen(falconLevel(mode));
}

export async function signFalcon(mode: FalconStampMode, message: Uint8Array, secretKey: Uint8Array) {
  const f = await getFalcon();
  return f.sign(secretKey, message, falconLevel(mode));
}

export async function verifyFalcon(
  mode: FalconStampMode,
  message: Uint8Array,
  publicKey: Uint8Array,
  signature: Uint8Array,
) {
  const f = await getFalcon();
  return f.verify(publicKey, message, signature, falconLevel(mode));
}

export function falconRootHex(input: { publicKey: Uint8Array; signature: Uint8Array }): string {
  const cat = new Uint8Array(input.publicKey.length + input.signature.length);
  cat.set(input.publicKey, 0);
  cat.set(input.signature, input.publicKey.length);
  return sha384Hex(cat);
}
