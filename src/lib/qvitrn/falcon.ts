import { loadFalcon, FALCON_512, FALCON_1024, FALCON_HONESTY } from "@qvitrn/falcon-wasm";
import { sha384Hex } from "./hash";
import { fromHex, toHex } from "./bytes";

export type FalconStampMode = "falcon-512" | "falcon-1024";

export const FALCON_STAMP_MODES: { id: FalconStampMode; label: string; level: 512 | 1024 }[] = [
  { id: "falcon-512", label: "falcon-512 (Round-3 Falcon-padded-512 — NOT FIPS 206)", level: 512 },
  { id: "falcon-1024", label: "falcon-1024 (Round-3 Falcon-padded-1024 — NOT FIPS 206)", level: 1024 },
];

export { FALCON_512, FALCON_1024, FALCON_HONESTY, toHex, fromHex };

export function falconLevel(mode: FalconStampMode): 512 | 1024 {
  return mode === "falcon-1024" ? 1024 : 512;
}

export function falconSizes(mode: FalconStampMode) {
  return falconLevel(mode) === 1024 ? FALCON_1024 : FALCON_512;
}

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

export async function verifyFalcon(mode: FalconStampMode, message: Uint8Array, publicKey: Uint8Array, signature: Uint8Array) {
  const f = await getFalcon();
  return f.verify(publicKey, message, signature, falconLevel(mode));
}

export function falconRootHex(input: { publicKey: Uint8Array; signature: Uint8Array }): string {
  const cat = new Uint8Array(input.publicKey.length + input.signature.length);
  cat.set(input.publicKey, 0);
  cat.set(input.signature, input.publicKey.length);
  return sha384Hex(cat);
}
