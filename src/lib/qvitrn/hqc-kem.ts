import { sha384Hex, sha384Text } from "./hash";
import { toHex, fromHex, utf8 } from "./bytes";

export const HQC_PAYLOAD_SCHEMA = "q-vitrn/hqc-payload@1";
export type JobKemMode = "plaintext-hash" | "mlkem768-wrapped" | "hqc-wrapped";

export const HQC_KEM_HONESTY =
  "Additive HQC KEM wrap (cyph/pqcrypto.js WASM). Encapsulates a 64-byte shared secret; AES-256-GCM encrypts payload (first 32 bytes of SS as key). HCS stores digests only. Experimental — not FIPS. Desk PoC.";

export type HqcWrapped = {
  mode: "hqc-wrapped";
  plaintextSha384: string;
  ciphertextSha384: string;
  hqcCiphertextHex: string;
  aesNonceHex: string;
  aesCiphertextHex: string;
  recipientPkSha384: string;
};

type HqcApi = {
  keyPair: () => Promise<{ publicKey: Uint8Array; privateKey: Uint8Array }>;
  encrypt: (pk: Uint8Array) => Promise<{ cyphertext: Uint8Array; secret: Uint8Array }>;
  decrypt: (ct: Uint8Array, sk: Uint8Array) => Promise<Uint8Array>;
};

/**
 * The hqc package is an Emscripten CommonJS build. In Node it calls eval("require")("fs"/"path"/"crypto")
 * and reads __dirname. The Vercel server bundle is ESM, where neither exists, so keygen failed with
 * "require is not defined". Give the global scope a real require before the module loads.
 * The WASM is inlined in the package, so no file is read.
 */
async function ensureCjsGlobals(): Promise<void> {
  const g = globalThis as typeof globalThis & { require?: unknown; __dirname?: string };
  if (typeof process === "undefined" || !process.versions?.node) return;
  if (typeof g.require !== "function") {
    const { createRequire } = await import("node:module");
    g.require = createRequire(import.meta.url);
  }
  if (typeof g.__dirname !== "string") g.__dirname = "/tmp";
}

async function loadHqc(): Promise<HqcApi> {
  await ensureCjsGlobals();
  const mod = await import("hqc");
  const raw = (mod as unknown as { default?: HqcApi }).default ?? (mod as unknown as HqcApi);
  return raw;
}

export async function hqcKeyPair(): Promise<{ publicKey: Uint8Array; privateKey: Uint8Array }> {
  const hqc = await loadHqc();
  const kp = await hqc.keyPair();
  return { publicKey: new Uint8Array(kp.publicKey), privateKey: new Uint8Array(kp.privateKey) };
}

export async function wrapPayloadHqc(input: {
  plaintext: string;
  recipientPublicKey: Uint8Array;
}): Promise<HqcWrapped> {
  const hqc = await loadHqc();
  const enc = await hqc.encrypt(input.recipientPublicKey);
  const ss = new Uint8Array(enc.secret);
  const key = ss.slice(0, 32);
  const plain = utf8(input.plaintext);
  const subtleKey = await crypto.subtle.importKey("raw", key as BufferSource, { name: "AES-GCM" }, false, ["encrypt"]);
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, subtleKey, plain as BufferSource),
  );
  return {
    mode: "hqc-wrapped",
    plaintextSha384: sha384Hex(plain),
    ciphertextSha384: sha384Hex(ct),
    hqcCiphertextHex: toHex(new Uint8Array(enc.cyphertext)),
    aesNonceHex: toHex(nonce),
    aesCiphertextHex: toHex(ct),
    recipientPkSha384: sha384Hex(input.recipientPublicKey),
  };
}

export async function unwrapPayloadHqc(input: {
  wrapped: HqcWrapped;
  recipientPrivateKey: Uint8Array;
}): Promise<{ ok: true; plaintext: string } | { ok: false; detail: string }> {
  try {
    const hqc = await loadHqc();
    const ss = await hqc.decrypt(fromHex(input.wrapped.hqcCiphertextHex), input.recipientPrivateKey);
    const key = new Uint8Array(ss).slice(0, 32);
    const subtleKey = await crypto.subtle.importKey("raw", key as BufferSource, { name: "AES-GCM" }, false, ["decrypt"]);
    const plain = new Uint8Array(
      await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: fromHex(input.wrapped.aesNonceHex) as BufferSource },
        subtleKey,
        fromHex(input.wrapped.aesCiphertextHex) as BufferSource,
      ),
    );
    if (sha384Hex(plain) !== input.wrapped.plaintextSha384) return { ok: false, detail: "plaintext hash mismatch" };
    return { ok: true, plaintext: new TextDecoder().decode(plain) };
  } catch (err) {
    return { ok: false, detail: String(err instanceof Error ? err.message : err).slice(0, 200) };
  }
}

export function hqcNote(wrapped: HqcWrapped): Record<string, unknown> {
  return {
    v: HQC_PAYLOAD_SCHEMA,
    mode: "hqc-wrapped",
    plaintextSha384: wrapped.plaintextSha384,
    ciphertextSha384: wrapped.ciphertextSha384,
    recipientPkSha384: wrapped.recipientPkSha384,
    hqcCiphertextSha384: sha384Text(wrapped.hqcCiphertextHex),
    honesty: "hqc-aesgcm-wrapped-payload-digest-only",
  };
}
