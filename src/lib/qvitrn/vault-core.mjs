/**
 * q-vitrn/vault@1
 *
 * The sealed package contains the file. AES-256-GCM encrypts every byte.
 * ML-KEM-768 (FIPS 203) wraps that 32-byte key to the recipient public key.
 * ML-DSA-65 (FIPS 204) signs the hashes so a different ciphertext will not verify.
 * Opening is decapsulation, then AES-GCM. It is not ZK and not homomorphic:
 * those do not return the file.
 */
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { ml_kem768 } from "@noble/post-quantum/ml-kem.js";
import { sha384 } from "@noble/hashes/sha2.js";
import { bytesToHex, hexToBytes } from "@noble/hashes/utils.js";

export const VAULT_VERSION = "q-vitrn/vault@1";
/** Browser package cap. The desk will not upload more than this. */
export const VAULT_MAX_PLAIN = 1_048_576;
/** Ciphertext copy written to a Hedera file. Larger files stay in the downloaded package only. */
export const VAULT_LEDGER_MAX = 12_288;
export const VAULT_STORE_TINYBARS = 100_000_000;

export const ML_KEM_768 = { publicKeyBytes: 1184, secretKeyBytes: 2400, ciphertextBytes: 1088 };
export const ML_DSA_65 = { publicKeyBytes: 1952, secretKeyBytes: 4032, signatureBytes: 3309 };

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

export function bytesToB64(bytes) {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const n = (a << 16) | (b << 8) | c;
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63];
    out += i + 1 < bytes.length ? B64[(n >> 6) & 63] : "=";
    out += i + 2 < bytes.length ? B64[n & 63] : "=";
  }
  return out;
}

export function b64ToBytes(value) {
  const clean = String(value).replace(/\s/g, "");
  if (clean.length % 4 !== 0 || /[^A-Za-z0-9+/=]/.test(clean)) throw new Error("Ciphertext is not base64.");
  const out = [];
  for (let i = 0; i < clean.length; i += 4) {
    const a = B64.indexOf(clean[i]);
    const b = B64.indexOf(clean[i + 1]);
    const c = clean[i + 2] === "=" ? 0 : B64.indexOf(clean[i + 2]);
    const d = clean[i + 3] === "=" ? 0 : B64.indexOf(clean[i + 3]);
    if (a < 0 || b < 0 || c < 0 || d < 0) throw new Error("Ciphertext is not base64.");
    const n = (a << 18) | (b << 12) | (c << 6) | d;
    out.push((n >> 16) & 255);
    if (clean[i + 2] !== "=") out.push((n >> 8) & 255);
    if (clean[i + 3] !== "=") out.push(n & 255);
  }
  return new Uint8Array(out);
}

export function sha384Hex(bytes) {
  return bytesToHex(sha384(bytes));
}

function utf8(value) {
  return new TextEncoder().encode(value);
}

export function cleanLabel(value, fallback) {
  const text = String(value ?? "")
    .replace(/[\r\n\u0000]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
  return text || fallback;
}

export function vaultCanonical(fields) {
  return [
    VAULT_VERSION,
    fields.name,
    fields.mime,
    String(fields.plainBytes),
    fields.plainSha384,
    fields.ctSha384,
    fields.kemCtSha384,
    fields.recipientPkSha384,
  ].join("\n");
}

export function stableStringify(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => stableStringify(item)).join(",")}]`;
  return `{${Object.keys(value)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`)
    .join(",")}}`;
}

export function generateVaultKeys() {
  const kem = ml_kem768.keygen();
  const seed = crypto.getRandomValues(new Uint8Array(32));
  const dsa = ml_dsa65.keygen(seed);
  return {
    v: "q-vitrn/vault-keys@1",
    kemPublicKey: bytesToHex(kem.publicKey),
    kemSecretKey: bytesToHex(kem.secretKey),
    dsaPublicKey: bytesToHex(dsa.publicKey),
    dsaSecretKey: bytesToHex(dsa.secretKey),
  };
}

async function aesEncrypt(keyBytes, plaintext) {
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "AES-GCM" }, false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plaintext));
  return { iv, ciphertext };
}

async function aesDecrypt(keyBytes, iv, ciphertext) {
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "AES-GCM" }, false, ["decrypt"]);
  return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ciphertext));
}

export async function sealVault({ name, mime, bytes, recipientPublicKey, signerSecretKey, signerPublicKey }) {
  if (!(bytes instanceof Uint8Array)) throw new Error("File bytes are missing.");
  if (bytes.length === 0) throw new Error("Empty file. There is nothing to seal.");
  if (bytes.length > VAULT_MAX_PLAIN) throw new Error(`File is ${bytes.length} bytes. The cap is ${VAULT_MAX_PLAIN}.`);
  const recipient = recipientPublicKey instanceof Uint8Array ? recipientPublicKey : hexToBytes(recipientPublicKey);
  const signerSk = signerSecretKey instanceof Uint8Array ? signerSecretKey : hexToBytes(signerSecretKey);
  const signerPk = signerPublicKey instanceof Uint8Array ? signerPublicKey : hexToBytes(signerPublicKey);
  if (recipient.length !== ML_KEM_768.publicKeyBytes) throw new Error("Recipient key is not ML-KEM-768.");
  if (signerSk.length !== ML_DSA_65.secretKeyBytes || signerPk.length !== ML_DSA_65.publicKeyBytes) {
    throw new Error("Signer key is not ML-DSA-65.");
  }
  const { cipherText, sharedSecret } = ml_kem768.encapsulate(recipient);
  if (sharedSecret.length !== 32 || cipherText.length !== ML_KEM_768.ciphertextBytes) {
    throw new Error("ML-KEM-768 did not return a 32-byte shared secret.");
  }
  const { iv, ciphertext } = await aesEncrypt(sharedSecret, bytes);
  const fields = {
    name: cleanLabel(name, "untitled"),
    mime: cleanLabel(mime, "application/octet-stream"),
    plainBytes: bytes.length,
    plainSha384: sha384Hex(bytes),
    ctSha384: sha384Hex(ciphertext),
    kemCtSha384: sha384Hex(cipherText),
    recipientPkSha384: sha384Hex(recipient),
  };
  const signature = ml_dsa65.sign(utf8(vaultCanonical(fields)), signerSk, { extraEntropy: false });
  if (signature.length !== ML_DSA_65.signatureBytes) throw new Error("ML-DSA-65 signature length is wrong.");
  return {
    v: VAULT_VERSION,
    kem: "ML-KEM-768",
    sig: "ML-DSA-65",
    ...fields,
    recipientPk: bytesToHex(recipient),
    signerPk: bytesToHex(signerPk),
    kemCiphertext: bytesToHex(cipherText),
    iv: bytesToHex(iv),
    ciphertext: bytesToB64(ciphertext),
    signature: bytesToHex(signature),
  };
}

export function verifyVaultPack(pack) {
  try {
    if (!pack || pack.v !== VAULT_VERSION || pack.kem !== "ML-KEM-768" || pack.sig !== "ML-DSA-65") {
      return { ok: false, detail: "This is not a q-vitrn/vault@1 package." };
    }
    if (!Number.isInteger(pack.plainBytes) || pack.plainBytes < 1 || pack.plainBytes > VAULT_MAX_PLAIN) {
      return { ok: false, detail: "plainBytes is missing or over the cap." };
    }
    const recipient = hexToBytes(pack.recipientPk);
    const signer = hexToBytes(pack.signerPk);
    const kemCt = hexToBytes(pack.kemCiphertext);
    const iv = hexToBytes(pack.iv);
    const signature = hexToBytes(pack.signature);
    const ciphertext = b64ToBytes(pack.ciphertext);
    if (recipient.length !== ML_KEM_768.publicKeyBytes) return { ok: false, detail: "Recipient key is not ML-KEM-768." };
    if (signer.length !== ML_DSA_65.publicKeyBytes) return { ok: false, detail: "Signer key is not ML-DSA-65." };
    if (kemCt.length !== ML_KEM_768.ciphertextBytes) return { ok: false, detail: "KEM ciphertext length is wrong." };
    if (iv.length !== 12) return { ok: false, detail: "AES nonce length is wrong." };
    if (signature.length !== ML_DSA_65.signatureBytes) return { ok: false, detail: "ML-DSA-65 signature length is wrong." };
    if (sha384Hex(ciphertext) !== pack.ctSha384) return { ok: false, detail: "Ciphertext does not match ctSha384. The package was altered." };
    if (sha384Hex(kemCt) !== pack.kemCtSha384) return { ok: false, detail: "KEM ciphertext does not match its hash." };
    if (sha384Hex(recipient) !== pack.recipientPkSha384) return { ok: false, detail: "Recipient key does not match its hash." };
    const fields = {
      name: pack.name,
      mime: pack.mime,
      plainBytes: pack.plainBytes,
      plainSha384: pack.plainSha384,
      ctSha384: pack.ctSha384,
      kemCtSha384: pack.kemCtSha384,
      recipientPkSha384: pack.recipientPkSha384,
    };
    const ok = ml_dsa65.verify(signature, utf8(vaultCanonical(fields)), signer);
    if (!ok) return { ok: false, detail: "ML-DSA-65 signature does not match this package." };
    return { ok: true, ciphertext };
  } catch (err) {
    return { ok: false, detail: err instanceof Error ? err.message : "Package failed verification." };
  }
}

export async function openVault(pack, kemSecretKeyHex) {
  const checked = verifyVaultPack(pack);
  if (!checked.ok) return checked;
  let secret;
  try {
    secret = hexToBytes(String(kemSecretKeyHex).replace(/^0x/, ""));
  } catch {
    return { ok: false, detail: "Secret key is not hex." };
  }
  if (secret.length !== ML_KEM_768.secretKeyBytes) return { ok: false, detail: "Secret key is not ML-KEM-768." };
  try {
    const shared = ml_kem768.decapsulate(hexToBytes(pack.kemCiphertext), secret);
    const plain = await aesDecrypt(shared, hexToBytes(pack.iv), checked.ciphertext);
    if (plain.length !== pack.plainBytes || sha384Hex(plain) !== pack.plainSha384) {
      return { ok: false, detail: "Opened bytes do not match the sealed hash." };
    }
    return { ok: true, bytes: plain, name: pack.name, mime: pack.mime, plainSha384: pack.plainSha384 };
  } catch {
    return { ok: false, detail: "This key cannot open the package. AES-GCM rejected it." };
  }
}

export function packBytes(pack) {
  return utf8(stableStringify(pack));
}

export function packSha384(pack) {
  return sha384Hex(packBytes(pack));
}

export function vaultStoreMessage(packSha) {
  return `q-vitrn/vault-store@1\n${packSha}`;
}
