/** Falcon stamp metadata — no WASM. Safe for client bundles. */
export type FalconStampMode = "falcon-512" | "falcon-1024";

export const FALCON_512 = {
  publicKeyBytes: 897,
  secretKeyBytes: 1281,
  signatureBytes: 666,
  algName: "Falcon-padded-512",
} as const;

export const FALCON_1024 = {
  publicKeyBytes: 1793,
  secretKeyBytes: 2305,
  signatureBytes: 1280,
  algName: "Falcon-padded-1024",
} as const;

export const FALCON_STAMP_MODES: { id: FalconStampMode; label: string; level: 512 | 1024 }[] = [
  { id: "falcon-512", label: "falcon-512 (Round-3 Falcon-padded-512 — NOT FIPS 206)", level: 512 },
  { id: "falcon-1024", label: "falcon-1024 (Round-3 Falcon-padded-1024 — NOT FIPS 206)", level: 1024 },
];

export const FALCON_HONESTY =
  "Round-3 Falcon-padded (PQClean clean) via WASM — NOT final FIPS 206 FN-DSA. Desk PoC. Update when FIPS 206 ships if encodings differ.";

export function falconLevel(mode: FalconStampMode): 512 | 1024 {
  return mode === "falcon-1024" ? 1024 : 512;
}

export function falconSizes(mode: FalconStampMode) {
  return falconLevel(mode) === 1024 ? FALCON_1024 : FALCON_512;
}
