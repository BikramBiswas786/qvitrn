import { ml_kem768 } from "@noble/post-quantum/ml-kem.js";
import { sha384Hex, sha384Text } from "./hash";
import { fromHex, toHex, utf8 } from "./bytes";

/** Additive job payload modes. Default plaintext-hash keeps prior behavior. */
export type JobPayloadMode = "plaintext-hash" | "mlkem768-wrapped" | "hqc-wrapped";

export const JOB_PAYLOAD_MODES: { id: JobPayloadMode; label: string }[] = [
  { id: "plaintext-hash", label: "plaintext-hash (default — SHA-384 only on HCS)" },
  { id: "mlkem768-wrapped", label: "mlkem768-wrapped (ML-KEM-768 + AES-GCM ciphertext)" },
  { id: "hqc-wrapped", label: "hqc-wrapped (HQC WASM + AES-GCM — experimental)" },
];

export const KEM_PAYLOAD_HONESTY =
  "Additive encrypted job payload mode: ML-KEM-768 encapsulates a 256-bit AES key; AES-256-GCM encrypts the job text. HCS still receives only digests + kem metadata (no raw plaintext). Recipient needs the ML-KEM secret key to unwrap. Academic desk PoC — not production key management.";

export const ML_KEM_768 = {
  publicKeyBytes: 1184,
  secretKeyBytes: 2400,
  ciphertextBytes: 1088,
  sharedSecretBytes: 32,
} as const;

export type KemKeypair = { publicKey: Uint8Array; secretKey: Uint8Array };

export function generateMlKem768(): KemKeypair {
  const keys = ml_kem768.keygen();
  return { publicKey: keys.publicKey, secretKey: keys.secretKey };
}

export type WrappedPayload = {
  mode: "mlkem768-wrapped";
  /** SHA-384 of plaintext utf8 */
  plaintextSha384: string;
  /** SHA-384 of ciphertext bytes */
  ciphertextSha384: string;
  kemCiphertextHex: string;
  aesNonceHex: string;
  aesCiphertextHex: string; // includes GCM tag at end (WebCrypto default)
  recipientPkSha384: string;
};

async function aesGcmEncrypt(keyBytes: Uint8Array, plaintext: Uint8Array): Promise<{ nonce: Uint8Array; ciphertext: Uint8Array }> {
  const key = await crypto.subtle.importKey("raw", keyBytes as BufferSource, { name: "AES-GCM" }, false, ["encrypt"]);
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, key, plaintext as BufferSource));
  return { nonce, ciphertext: ct };
}

async function aesGcmDecrypt(keyBytes: Uint8Array, nonce: Uint8Array, ciphertext: Uint8Array): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", keyBytes as BufferSource, { name: "AES-GCM" }, false, ["decrypt"]);
  return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: nonce as BufferSource }, key, ciphertext as BufferSource));
}

export async function wrapPayloadMlKem768(input: {
  plaintext: string;
  recipientPublicKey: Uint8Array;
}): Promise<WrappedPayload> {
  if (input.recipientPublicKey.length !== ML_KEM_768.publicKeyBytes) {
    throw new Error("recipientPublicKey must be ML-KEM-768.");
  }
  const plain = utf8(input.plaintext);
  const { cipherText, sharedSecret } = ml_kem768.encapsulate(input.recipientPublicKey);
  // Use first 32 bytes of shared secret as AES-256 key (already 32).
  const { nonce, ciphertext } = await aesGcmEncrypt(sharedSecret, plain);
  return {
    mode: "mlkem768-wrapped",
    plaintextSha384: sha384Hex(plain),
    ciphertextSha384: sha384Hex(ciphertext),
    kemCiphertextHex: toHex(cipherText),
    aesNonceHex: toHex(nonce),
    aesCiphertextHex: toHex(ciphertext),
    recipientPkSha384: sha384Hex(input.recipientPublicKey),
  };
}

export async function unwrapPayloadMlKem768(input: {
  wrapped: WrappedPayload;
  recipientSecretKey: Uint8Array;
}): Promise<{ ok: true; plaintext: string } | { ok: false; detail: string }> {
  try {
    if (input.recipientSecretKey.length !== ML_KEM_768.secretKeyBytes) {
      return { ok: false, detail: "secret key must be ML-KEM-768." };
    }
    const kemCt = fromHex(input.wrapped.kemCiphertextHex);
    const ss = ml_kem768.decapsulate(kemCt, input.recipientSecretKey);
    const nonce = fromHex(input.wrapped.aesNonceHex);
    const ct = fromHex(input.wrapped.aesCiphertextHex);
    const plain = await aesGcmDecrypt(ss, nonce, ct);
    const text = new TextDecoder().decode(plain);
    if (sha384Hex(plain) !== input.wrapped.plaintextSha384) {
      return { ok: false, detail: "plaintext SHA-384 mismatch after unwrap." };
    }
    return { ok: true, plaintext: text };
  } catch (err) {
    return { ok: false, detail: String(err instanceof Error ? err.message : err).slice(0, 200) };
  }
}

export function kemWrapNote(wrapped: WrappedPayload): Record<string, unknown> {
  return {
    v: "q-vitrn/kem-payload@1",
    mode: wrapped.mode,
    plaintextSha384: wrapped.plaintextSha384,
    ciphertextSha384: wrapped.ciphertextSha384,
    recipientPkSha384: wrapped.recipientPkSha384,
    kemCiphertextSha384: sha384Text(wrapped.kemCiphertextHex),
    honesty: "mlkem768-aesgcm-wrapped-payload-digest-only-on-hcs",
  };
}
