/** Falcon-padded (PQClean clean) sizes. Round-3 Falcon, NOT final FIPS 206 FN-DSA. */
export declare const FALCON_512: {
  readonly publicKeyBytes: 897;
  readonly secretKeyBytes: 1281;
  readonly signatureBytes: 666;
  readonly algName: "Falcon-padded-512";
};
export declare const FALCON_1024: {
  readonly publicKeyBytes: 1793;
  readonly secretKeyBytes: 2305;
  readonly signatureBytes: 1280;
  readonly algName: "Falcon-padded-1024";
};

export type FalconLevel = 512 | 1024;

export type FalconKeys = {
  publicKey: Uint8Array;
  secretKey: Uint8Array;
};

export type FalconModule = {
  ready: Promise<void>;
  keygen(level?: FalconLevel): FalconKeys;
  sign(secretKey: Uint8Array, message: Uint8Array, level?: FalconLevel): Uint8Array;
  verify(publicKey: Uint8Array, message: Uint8Array, signature: Uint8Array, level?: FalconLevel): boolean;
  /** NIST KAT: seed 48-byte entropy, then keygen/sign become deterministic. */
  nistKatInit(entropy48: Uint8Array): void;
  useSystemRng(): void;
};

/** Load the WASM module once. Safe in Node and Vercel serverless. */
export declare function loadFalcon(wasmPath?: string): Promise<FalconModule>;

export declare const FALCON_HONESTY: string;
