// @ts-nocheck
/**
 * q-vitrn/vault
 *
 * The sealed package contains the file. AES-256-GCM encrypts every byte.
 * vault@1 wraps the AES key with ML-KEM-768 only.
 * vault@2 wraps it with ML-KEM-768 and X25519 together: the AES key is
 * SHA-256 of both shared secrets, so breaking only one of them does not
 * open the file. ML-DSA-65 and SLH-DSA-SHA2-128s both sign the package.
 * Opening is decapsulation, then AES-GCM. It is not ZK and not homomorphic.
 * The plaintext never leaves the browser. Lose the secret and nobody can open it.
 */
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { ml_kem768 } from "@noble/post-quantum/ml-kem.js";
import { slh_dsa_sha2_128s } from "@noble/post-quantum/slh-dsa.js";
import { x25519 } from "@noble/curves/ed25519.js";
import { sha256, sha384 } from "@noble/hashes/sha2.js";
import { bytesToHex, hexToBytes } from "@noble/hashes/utils.js";

/**
 * @typedef {Record<string, any>} VaultPack A parsed .qvault package (JSON).
 * @typedef {{ v: string, name: string, mime: string, plainBytes: number, plainSha384: string, ctSha384: string,
 *   kemCtSha384: string, recipientPkSha384: string, xEphemeralSha384?: string, xRecipientPkSha384?: string,
 *   slhPkSha384?: string }} VaultFields
 * @typedef {{ ok: false, detail: string }} VaultFail
 */

export const VAULT_V1 = "q-vitrn/vault@1";
export const VAULT_V2 = "q-vitrn/vault@2";
export const VAULT_VERSION = VAULT_V2;
/** Browser package cap. A few megabytes stay in the downloaded .qvault. */
export const VAULT_MAX_PLAIN = 8 * 1024 * 1024;
/**
 * Hedera's file service refuses a file past 1,048,576 bytes.
 * The on-chain copy stops at 1,000,000 bytes of the sealed package, under that cap.
 */
export const HEDERA_FILE_MAX = 1_000_000;
/** One Hedera FileAppend. A larger HTTP body needs more than one consensus round and can die on a serverless timeout. */
export const VAULT_CHUNK_BYTES = 4_096;
/** @deprecated plaintext is no longer the ledger cap. Use HEDERA_FILE_MAX on the package. */
export const VAULT_LEDGER_MAX = HEDERA_FILE_MAX;
export const VAULT_PACKAGE_MAX = HEDERA_FILE_MAX;
/** The desk pays about 6.5 HBAR per 4,096-byte append, so the 1 HBAR copy takes up to 12 pieces. */
export const VAULT_DESK_COPY_MAX = 49_152;
export const VAULT_STORE_TINYBARS = 100_000_000;
/** One store request. A multi-megabyte package is uploaded in VAULT_CHUNK_BYTES pieces, not one body. */
export const VAULT_HTTP_BODY_MAX = 200_000;
/** Files larger than the encrypted package become a fingerprint. Nothing over this is hashed. */
export const VAULT_FINGERPRINT_MAX = 64 * 1024 * 1024;

/**
 * @param {number} size
 * @returns {"encrypted" | "fingerprint" | "too-large"}
 */
export function vaultMode(size) {
  if (!Number.isInteger(size) || size < 0) return "too-large";
  if (size > VAULT_FINGERPRINT_MAX) return "too-large";
  if (size > VAULT_MAX_PLAIN) return "fingerprint";
  return "encrypted";
}

/**
 * Fingerprint only. The returned text does not contain the file bytes.
 * @param {string} name
 * @param {string} mime
 * @param {Uint8Array} bytes
 */
export function fingerprintManifest(name, mime, bytes) {
  return JSON.stringify({
    v: "q-vitrn/vault-manifest@1",
    name,
    mime,
    plainBytes: bytes.length,
    plainSha384: sha384Hex(bytes),
    note: "Fingerprint only. The file bytes are not in this package, not in this browser vault, and not on Midnight.",
  });
}


export const ML_KEM_768 = { publicKeyBytes: 1184, secretKeyBytes: 2400, ciphertextBytes: 1088 };
export const ML_DSA_65 = { publicKeyBytes: 1952, secretKeyBytes: 4032, signatureBytes: 3309 };
export const X25519_LEN = 32;
export const SLH_DSA_128S = {
  publicKeyBytes: slh_dsa_sha2_128s.lengths.publicKey,
  secretKeyBytes: slh_dsa_sha2_128s.lengths.secretKey,
  signatureBytes: slh_dsa_sha2_128s.lengths.signature,
  seedBytes: /** @type {number} */ (slh_dsa_sha2_128s.lengths.seed),
};

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** @param {Uint8Array} bytes */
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

/** @param {string} value */
export function b64ToBytes(value) {
  const clean = String(value).replace(/\s/g, "");
  if (clean.length % 4 !== 0 || /[^A-Za-z0-9+/=]/.test(clean)) throw new Error("Ciphertext is not base64.");
  /** @type {number[]} */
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

/** @param {Uint8Array} bytes */
export function sha384Hex(bytes) {
  return bytesToHex(sha384(bytes));
}

/** Public statement. The topic can hold the hashes. It cannot hold the signatures: ML-DSA-65 is 3,309 bytes and SLH-DSA is 7,856, and a topic message stops at 1,024. */
export const PREDICATE_V = "q-vitrn/vault-predicate@1";

/** @param {{ packSha384: string, plainSha384: string, label: string }} input */
export function predicateCanonical({ packSha384, plainSha384, label }) {
  const text = cleanLabel(label, "");
  if (!text) throw new Error("The public statement is empty.");
  if (!/^[0-9a-f]{96}$/.test(String(packSha384)) || !/^[0-9a-f]{96}$/.test(String(plainSha384))) {
    throw new Error("A vault statement needs two SHA-384 hashes.");
  }
  return `${PREDICATE_V}\n${packSha384}\n${plainSha384}\n${text}`;
}

/**
 * @param {string} canonical
 * @param {string | Uint8Array} dsaSecretKey
 * @param {string | Uint8Array} slhSecretKey
 */
export function signPredicate(canonical, dsaSecretKey, slhSecretKey) {
  const msg = utf8(canonical);
  const signature = ml_dsa65.sign(msg, asBytes(dsaSecretKey, "Signer key"), { extraEntropy: false });
  const slhSignature = slh_dsa_sha2_128s.sign(msg, asBytes(slhSecretKey, "SLH-DSA key"));
  if (signature.length !== ML_DSA_65.signatureBytes || slhSignature.length !== SLH_DSA_128S.signatureBytes) {
    throw new Error("Predicate signature length is wrong.");
  }
  return { signature: bytesToHex(signature), slhSignature: bytesToHex(slhSignature) };
}

/**
 * @param {string} canonical
 * @param {string} signerPk
 * @param {string} signature
 * @param {string} slhPk
 * @param {string} slhSignature
 */
export function verifyPredicate(canonical, signerPk, signature, slhPk, slhSignature) {
  try {
    const msg = utf8(canonical);
    const mldsa = ml_dsa65.verify(hexToBytes(signature), msg, hexToBytes(signerPk));
    const slh = slh_dsa_sha2_128s.verify(hexToBytes(slhSignature), msg, hexToBytes(slhPk));
    return Boolean(mldsa && slh);
  } catch {
    return false;
  }
}

/**
 * The bytes that re-check a topic statement. They are not written into the
 * .qvault: packSha384 covers the whole package, and the topic already recorded
 * that hash. The package signatures inside the .qvault sign the sealed file,
 * not this statement.
 */
export const PREDICATE_FILE_V = "q-vitrn/vault-predicate-file@1";

/** @param {{ label: string, signature: string, slhSignature: string, topic?: unknown, sequence?: unknown, tx?: unknown }} input */
export function predicateFile({ label, signature, slhSignature, topic, sequence, tx }) {
  const text = cleanLabel(label, "");
  if (!text) throw new Error("The public statement is empty.");
  const sig = String(signature ?? "").replace(/^0x/, "").toLowerCase();
  const slh = String(slhSignature ?? "").replace(/^0x/, "").toLowerCase();
  if (!/^[0-9a-f]+$/.test(sig) || !/^[0-9a-f]+$/.test(slh)) throw new Error("Predicate signatures must be hex.");
  return {
    v: PREDICATE_FILE_V,
    label: text,
    signature: sig,
    slhSignature: slh,
    topic: String(topic ?? ""),
    sequence: String(sequence ?? ""),
    tx: String(tx ?? ""),
  };
}

/** Topic note plus the .qvault public keys plus the predicate file. No website. */
/**
 * @param {Record<string, any> | null | undefined} note
 * @param {VaultPack | null | undefined} pack
 * @param {Record<string, any> | null | undefined} sidecar
 */
export function checkPredicateAgainstNote(note, pack, sidecar) {
  if (!note || note.v !== PREDICATE_V) return { ok: false, detail: "Topic note is not a vault predicate." };
  if (!pack || typeof pack.signerPk !== "string" || typeof pack.slhPk !== "string") {
    return { ok: false, detail: "The .qvault has no lattice public keys." };
  }
  if (!sidecar || sidecar.v !== PREDICATE_FILE_V) {
    return { ok: false, detail: "Predicate file is not q-vitrn/vault-predicate-file@1. The signatures inside the .qvault sign the package, not this statement." };
  }
  let packSha = "";
  try {
    packSha = packSha384(pack);
  } catch (err) {
    return { ok: false, detail: err instanceof Error ? err.message : "Package hash failed." };
  }
  if (packSha !== note.packSha384) return { ok: false, detail: "Package hash does not match the topic." };
  if (pack.plainSha384 !== note.plainSha384) return { ok: false, detail: "Plaintext hash does not match the topic." };
  const label = cleanLabel(sidecar.label, "");
  if (!label || label !== note.label) return { ok: false, detail: "Statement label does not match the topic." };
  let canonical = "";
  try {
    canonical = predicateCanonical({ packSha384: note.packSha384, plainSha384: note.plainSha384, label: note.label });
  } catch (err) {
    return { ok: false, detail: err instanceof Error ? err.message : "Bad statement." };
  }
  let sigBytes;
  let slhBytes;
  let pkBytes;
  try {
    sigBytes = hexToBytes(sidecar.signature);
    slhBytes = hexToBytes(sidecar.slhSignature);
    pkBytes = hexToBytes(pack.signerPk);
  } catch {
    return { ok: false, detail: "Signature or public key is not hex." };
  }
  if (sha384Hex(sigBytes) !== note.sigSha384) return { ok: false, detail: "ML-DSA signature hash does not match the topic." };
  if (sha384Hex(slhBytes) !== note.slhSigSha384) return { ok: false, detail: "SLH-DSA signature hash does not match the topic." };
  if (sha384Hex(pkBytes) !== note.signerPkSha384) return { ok: false, detail: "ML-DSA public key hash does not match the topic." };
  if (!verifyPredicate(canonical, pack.signerPk, sidecar.signature, pack.slhPk, sidecar.slhSignature)) {
    return { ok: false, detail: "Lattice signatures do not verify." };
  }
  return { ok: true, canonical, packSha384: packSha, label };
}

/** @param {string} value */
function utf8(value) {
  return new TextEncoder().encode(value);
}

/** @param {...Uint8Array} parts */
function concatBytes(...parts) {
  const n = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(n);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

/** Both shared secrets are required. Breaking only ML-KEM or only X25519 does not yield this key. */
/**
 * @param {Uint8Array} mlkemShared
 * @param {Uint8Array} xShared
 */
export function hybridAesKey(mlkemShared, xShared) {
  return sha256(concatBytes(utf8("q-vitrn/vault@2\n"), mlkemShared, xShared));
}

/**
 * @param {unknown} value
 * @param {string} fallback
 * @returns {string}
 */
export function cleanLabel(value, fallback) {
  const text = String(value ?? "")
    .replace(/[\r\n\u0000]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
  return text || fallback;
}

/** @param {VaultFields} fields */
export function vaultCanonical(fields) {
  const lines = [
    fields.v || VAULT_V1,
    fields.name,
    fields.mime,
    String(fields.plainBytes),
    fields.plainSha384,
    fields.ctSha384,
    fields.kemCtSha384,
    fields.recipientPkSha384,
  ];
  if (fields.v === VAULT_V2) {
    lines.push(String(fields.xEphemeralSha384), String(fields.xRecipientPkSha384), String(fields.slhPkSha384));
  }
  return lines.join("\n");
}

/**
 * @param {unknown} value
 * @returns {string}
 */
export function stableStringify(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => stableStringify(item)).join(",")}]`;
  const record = /** @type {Record<string, unknown>} */ (value);
  return `{${Object.keys(record)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stableStringify(record[key])}`)
    .join(",")}}`;
}

export function generateVaultKeys() {
  const kem = ml_kem768.keygen();
  const seed = crypto.getRandomValues(new Uint8Array(32));
  const dsa = ml_dsa65.keygen(seed);
  const xSecret = x25519.utils.randomPrivateKey();
  const xPublic = x25519.getPublicKey(xSecret);
  const slhSeed = crypto.getRandomValues(new Uint8Array(SLH_DSA_128S.seedBytes));
  const slh = slh_dsa_sha2_128s.keygen(slhSeed);
  return {
    v: "q-vitrn/vault-keys@2",
    kemPublicKey: bytesToHex(kem.publicKey),
    kemSecretKey: bytesToHex(kem.secretKey),
    xPublicKey: bytesToHex(xPublic),
    xSecretKey: bytesToHex(xSecret),
    dsaPublicKey: bytesToHex(dsa.publicKey),
    dsaSecretKey: bytesToHex(dsa.secretKey),
    slhPublicKey: bytesToHex(slh.publicKey),
    slhSecretKey: bytesToHex(slh.secretKey),
  };
}

/**
 * @param {Uint8Array} keyBytes
 * @param {Uint8Array} plaintext
 */
async function aesEncrypt(keyBytes, plaintext) {
  const key = await crypto.subtle.importKey("raw", /** @type {Uint8Array<ArrayBuffer>} */ (keyBytes), { name: "AES-GCM" }, false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, /** @type {Uint8Array<ArrayBuffer>} */ (plaintext)));
  return { iv, ciphertext };
}

/**
 * @param {Uint8Array} keyBytes
 * @param {Uint8Array} iv
 * @param {Uint8Array} ciphertext
 */
async function aesDecrypt(keyBytes, iv, ciphertext) {
  const key = await crypto.subtle.importKey("raw", /** @type {Uint8Array<ArrayBuffer>} */ (keyBytes), { name: "AES-GCM" }, false, ["decrypt"]);
  return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: /** @type {Uint8Array<ArrayBuffer>} */ (iv) }, key, /** @type {Uint8Array<ArrayBuffer>} */ (ciphertext)));
}

/**
 * @param {unknown} value
 * @param {string} label
 * @returns {Uint8Array}
 */
function asBytes(value, label) {
  if (value instanceof Uint8Array) return value;
  if (typeof value !== "string" || !value) throw new Error(`${label} is missing.`);
  return hexToBytes(value.replace(/^0x/, ""));
}

/**
 * @param {{ name?: string, mime?: string, bytes: Uint8Array, recipientPublicKey: string | Uint8Array,
 *   signerSecretKey: string | Uint8Array, signerPublicKey: string | Uint8Array, xPublicKey?: string | Uint8Array,
 *   slhPublicKey?: string | Uint8Array, slhSecretKey?: string | Uint8Array }} input
 */
export async function sealVault({
  name,
  mime,
  bytes,
  recipientPublicKey,
  signerSecretKey,
  signerPublicKey,
  xPublicKey,
  slhPublicKey,
  slhSecretKey,
}) {
  if (!(bytes instanceof Uint8Array)) throw new Error("File bytes are missing.");
  if (bytes.length === 0) throw new Error("Empty file. There is nothing to seal.");
  if (bytes.length > VAULT_MAX_PLAIN) throw new Error(`File is ${bytes.length} bytes. The cap is ${VAULT_MAX_PLAIN}.`);
  const recipient = asBytes(recipientPublicKey, "Recipient key");
  const signerSk = asBytes(signerSecretKey, "Signer key");
  const signerPk = asBytes(signerPublicKey, "Signer key");
  if (recipient.length !== ML_KEM_768.publicKeyBytes) throw new Error("Recipient key is not ML-KEM-768.");
  if (signerSk.length !== ML_DSA_65.secretKeyBytes || signerPk.length !== ML_DSA_65.publicKeyBytes) {
    throw new Error("Signer key is not ML-DSA-65.");
  }
  const hybrid = Boolean(xPublicKey && slhPublicKey && slhSecretKey);
  const { cipherText, sharedSecret } = ml_kem768.encapsulate(recipient);
  if (sharedSecret.length !== 32 || cipherText.length !== ML_KEM_768.ciphertextBytes) {
    throw new Error("ML-KEM-768 did not return a 32-byte shared secret.");
  }
  let aesKey = sharedSecret;
  let xEphemeral = null;
  let xRecipient = null;
  let slhPk = null;
  let slhSig = null;
  if (hybrid) {
    xRecipient = asBytes(xPublicKey, "X25519 key");
    slhPk = asBytes(slhPublicKey, "SLH-DSA key");
    const slhSk = asBytes(slhSecretKey, "SLH-DSA key");
    if (xRecipient.length !== X25519_LEN) throw new Error("Recipient X25519 key is not 32 bytes.");
    if (slhPk.length !== SLH_DSA_128S.publicKeyBytes || slhSk.length !== SLH_DSA_128S.secretKeyBytes) {
      throw new Error("SLH-DSA-SHA2-128s key length is wrong.");
    }
    const ephSk = x25519.utils.randomPrivateKey();
    xEphemeral = x25519.getPublicKey(ephSk);
    const xShared = x25519.getSharedSecret(ephSk, xRecipient);
    if (xShared.length !== 32) throw new Error("X25519 did not return a 32-byte shared secret.");
    aesKey = hybridAesKey(sharedSecret, xShared);
  }
  const { iv, ciphertext } = await aesEncrypt(aesKey, bytes);
  /** @type {VaultFields} */
  const fields = {
    v: hybrid ? VAULT_V2 : VAULT_V1,
    name: cleanLabel(name, "untitled"),
    mime: cleanLabel(mime, "application/octet-stream"),
    plainBytes: bytes.length,
    plainSha384: sha384Hex(bytes),
    ctSha384: sha384Hex(ciphertext),
    kemCtSha384: sha384Hex(cipherText),
    recipientPkSha384: sha384Hex(recipient),
  };
  if (hybrid) {
    fields.xEphemeralSha384 = sha384Hex(/** @type {Uint8Array} */ (xEphemeral));
    fields.xRecipientPkSha384 = sha384Hex(/** @type {Uint8Array} */ (xRecipient));
    fields.slhPkSha384 = sha384Hex(/** @type {Uint8Array} */ (slhPk));
  }
  const canon = utf8(vaultCanonical(fields));
  const signature = ml_dsa65.sign(canon, signerSk, { extraEntropy: false });
  if (signature.length !== ML_DSA_65.signatureBytes) throw new Error("ML-DSA-65 signature length is wrong.");
  if (hybrid) {
    slhSig = slh_dsa_sha2_128s.sign(canon, asBytes(slhSecretKey, "SLH-DSA key"));
    if (slhSig.length !== SLH_DSA_128S.signatureBytes) throw new Error("SLH-DSA signature length is wrong.");
  }
  return {
    v: fields.v,
    kem: hybrid ? "ML-KEM-768+X25519" : "ML-KEM-768",
    cipher: "AES-256-GCM",
    sig: hybrid ? "ML-DSA-65+SLH-DSA-SHA2-128s" : "ML-DSA-65",
    .../** @type {Partial<VaultFields>} */ (fields),
    recipientPk: bytesToHex(recipient),
    signerPk: bytesToHex(signerPk),
    kemCiphertext: bytesToHex(cipherText),
    iv: bytesToHex(iv),
    ciphertext: bytesToB64(ciphertext),
    signature: bytesToHex(signature),
    ...(hybrid
      ? {
          xEphemeralPk: bytesToHex(/** @type {Uint8Array} */ (xEphemeral)),
          xRecipientPk: bytesToHex(/** @type {Uint8Array} */ (xRecipient)),
          slhPk: bytesToHex(/** @type {Uint8Array} */ (slhPk)),
          slhSignature: bytesToHex(/** @type {Uint8Array} */ (slhSig)),
        }
      : {}),
  };
}

/**
 * @param {VaultPack} pack
 * @returns {{ ok: true, ciphertext: Uint8Array<ArrayBuffer>, fields: VaultFields } | VaultFail}
 */
function checkCommon(pack) {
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
  /** @type {VaultFields} */
  const fields = {
    v: pack.v,
    name: pack.name,
    mime: pack.mime,
    plainBytes: pack.plainBytes,
    plainSha384: pack.plainSha384,
    ctSha384: pack.ctSha384,
    kemCtSha384: pack.kemCtSha384,
    recipientPkSha384: pack.recipientPkSha384,
  };
  if (pack.v === VAULT_V2) {
    fields.xEphemeralSha384 = pack.xEphemeralSha384;
    fields.xRecipientPkSha384 = pack.xRecipientPkSha384;
    fields.slhPkSha384 = pack.slhPkSha384;
  }
  const ok = ml_dsa65.verify(signature, utf8(vaultCanonical(fields)), signer);
  if (!ok) return { ok: false, detail: "ML-DSA-65 signature does not match this package." };
  return { ok: true, ciphertext, fields };
}

/**
 * @param {VaultPack | null | undefined} pack
 * @returns {{ ok: true, ciphertext: Uint8Array<ArrayBuffer>, fields?: VaultFields } | VaultFail}
 */
export function verifyVaultPack(pack) {
  try {
    if (!pack || (pack.v !== VAULT_V1 && pack.v !== VAULT_V2)) {
      return { ok: false, detail: "This is not a q-vitrn vault package." };
    }
    if (pack.v === VAULT_V1) {
      if (pack.kem !== "ML-KEM-768" || pack.sig !== "ML-DSA-65") {
        return { ok: false, detail: "This is not a q-vitrn/vault@1 package." };
      }
      return checkCommon(pack);
    }
    if (pack.kem !== "ML-KEM-768+X25519" || pack.sig !== "ML-DSA-65+SLH-DSA-SHA2-128s") {
      return { ok: false, detail: "This is not a q-vitrn/vault@2 package." };
    }
    const checked = checkCommon(pack);
    if (!checked.ok) return checked;
    const xEphemeral = hexToBytes(pack.xEphemeralPk);
    const xRecipient = hexToBytes(pack.xRecipientPk);
    const slhPk = hexToBytes(pack.slhPk);
    const slhSig = hexToBytes(pack.slhSignature);
    if (xEphemeral.length !== X25519_LEN || xRecipient.length !== X25519_LEN) return { ok: false, detail: "X25519 key length is wrong." };
    if (slhPk.length !== SLH_DSA_128S.publicKeyBytes) return { ok: false, detail: "SLH-DSA public key length is wrong." };
    if (slhSig.length !== SLH_DSA_128S.signatureBytes) return { ok: false, detail: "SLH-DSA signature length is wrong." };
    if (sha384Hex(xEphemeral) !== pack.xEphemeralSha384) return { ok: false, detail: "X25519 ephemeral key does not match its hash." };
    if (sha384Hex(xRecipient) !== pack.xRecipientPkSha384) return { ok: false, detail: "X25519 recipient key does not match its hash." };
    if (sha384Hex(slhPk) !== pack.slhPkSha384) return { ok: false, detail: "SLH-DSA key does not match its hash." };
    const slhOk = slh_dsa_sha2_128s.verify(slhSig, utf8(vaultCanonical(checked.fields)), slhPk);
    if (!slhOk) return { ok: false, detail: "SLH-DSA signature does not match this package." };
    return { ok: true, ciphertext: checked.ciphertext };
  } catch (err) {
    return { ok: false, detail: err instanceof Error ? err.message : "Package failed verification." };
  }
}

/** @param {unknown} secret */
function kemSecretOf(secret) {
  if (typeof secret === "string") return secret;
  const keys = /** @type {{ kemSecretKey?: unknown } | null} */ (secret && typeof secret === "object" ? secret : null);
  if (keys && typeof keys.kemSecretKey === "string") return keys.kemSecretKey;
  return "";
}

/**
 * @param {VaultPack} pack
 * @param {string | Record<string, unknown>} secret
 * @returns {Promise<{ ok: true, bytes: Uint8Array<ArrayBuffer>, name: string, mime: string, plainSha384: string } | VaultFail>}
 */
export async function openVault(pack, secret) {
  const checked = verifyVaultPack(pack);
  if (!checked.ok) return checked;
  let kemSecret;
  try {
    kemSecret = hexToBytes(String(kemSecretOf(secret)).replace(/^0x/, ""));
  } catch {
    return { ok: false, detail: "Secret key is not hex." };
  }
  if (kemSecret.length !== ML_KEM_768.secretKeyBytes) return { ok: false, detail: "Secret key is not ML-KEM-768." };
  try {
    const mlkemShared = ml_kem768.decapsulate(hexToBytes(pack.kemCiphertext), kemSecret);
    let aesKey = mlkemShared;
    if (pack.v === VAULT_V2) {
      const xSecretHex = secret && typeof secret === "object" ? secret.xSecretKey : "";
      if (!xSecretHex) return { ok: false, detail: "This package needs vault-keys.json. The ML-KEM secret alone does not open a hybrid vault." };
      const xSecret = hexToBytes(String(xSecretHex).replace(/^0x/, ""));
      if (xSecret.length !== X25519_LEN) return { ok: false, detail: "X25519 secret is not 32 bytes." };
      const xShared = x25519.getSharedSecret(xSecret, hexToBytes(pack.xEphemeralPk));
      aesKey = hybridAesKey(mlkemShared, xShared);
    }
    const plain = await aesDecrypt(aesKey, hexToBytes(pack.iv), checked.ciphertext);
    if (plain.length !== pack.plainBytes || sha384Hex(plain) !== pack.plainSha384) {
      return { ok: false, detail: "Opened bytes do not match the sealed hash." };
    }
    return { ok: true, bytes: plain, name: pack.name, mime: pack.mime, plainSha384: pack.plainSha384 };
  } catch {
    return { ok: false, detail: "This key cannot open the package. AES-GCM rejected it." };
  }
}

/**
 * Open a package and seal it again as vault@2. The link names both package fingerprints.
 * It does not make the old ciphertext safe, and it refuses a wrap that drops X25519 or SLH-DSA.
 * @param {VaultPack} pack
 * @param {string | Record<string, unknown>} secret
 * @param {Record<string, string>} nextKeys
 */
export async function rewrapVault(pack, secret, nextKeys) {
  const opened = await openVault(pack, secret);
  if (!opened.ok) return opened;
  if (!nextKeys?.xPublicKey || !nextKeys?.slhPublicKey || !nextKeys?.slhSecretKey) {
    return { ok: false, detail: "Rewrap refuses a version that drops X25519 or SLH-DSA. Nothing was written." };
  }
  const next = await sealVault({
    name: opened.name,
    mime: opened.mime,
    bytes: opened.bytes,
    recipientPublicKey: nextKeys.kemPublicKey,
    signerSecretKey: nextKeys.dsaSecretKey,
    signerPublicKey: nextKeys.dsaPublicKey,
    xPublicKey: nextKeys.xPublicKey,
    slhPublicKey: nextKeys.slhPublicKey,
    slhSecretKey: nextKeys.slhSecretKey,
  });
  if (next.v !== VAULT_V2) return { ok: false, detail: "Rewrap did not produce q-vitrn/vault@2." };
  return {
    ok: true,
    pack: next,
    link: {
      v: "q-vitrn/vault-migrate@1",
      fromVersion: pack.v,
      toVersion: next.v,
      fromSha384: packSha384(pack),
      toSha384: packSha384(next),
      plainSha384: opened.plainSha384,
      note: "New ciphertext. The old package is unchanged. This link is not a claim that the old ciphertext is safe against a future break.",
    },
  };
}

/** @param {unknown} pack */
export function packBytes(pack) {
  return utf8(stableStringify(pack));
}

/** @param {unknown} pack */
export function packSha384(pack) {
  return sha384Hex(packBytes(pack));
}

/** @param {string} packSha */
export function vaultStoreMessage(packSha) {
  return `q-vitrn/vault-store@1\n${packSha}`;
}
