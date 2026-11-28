import { gcm } from "@noble/ciphers/aes.js";
import { sha256, sha384 } from "@noble/hashes/sha2.js";
import { bytesToHex, hexToBytes } from "@noble/hashes/utils.js";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { ml_kem768 } from "@noble/post-quantum/ml-kem.js";
import { slh_dsa_sha2_128f } from "@noble/post-quantum/slh-dsa.js";

const text = new TextEncoder();

export function randomBytes(length) {
  const out = new Uint8Array(length);
  crypto.getRandomValues(out);
  return out;
}

export function deskIdFromPublicKey(publicKey) {
  return `desk_${bytesToHex(sha256(publicKey)).slice(0, 32)}`;
}

export function generateDeskKeys() {
  const dsa = ml_dsa65.keygen();
  const kem = ml_kem768.keygen();
  const deskId = deskIdFromPublicKey(dsa.publicKey);
  return {
    deskId,
    dsaPk: bytesToHex(dsa.publicKey),
    dsaSk: bytesToHex(dsa.secretKey),
    kemPk: bytesToHex(kem.publicKey),
    kemSk: bytesToHex(kem.secretKey),
  };
}

function aadFor(objectId) {
  return text.encode(`qv-dataset-seal@1\n${objectId}`);
}

export function sealTo(plaintext, recipientPublicKey, objectId) {
  const plain = typeof plaintext === "string" ? text.encode(plaintext) : plaintext;
  const { cipherText, sharedSecret } = ml_kem768.encapsulate(recipientPublicKey);
  const nonce = randomBytes(12);
  const aesCiphertext = gcm(sharedSecret, nonce, aadFor(objectId)).encrypt(plain);
  return {
    kemCiphertextHex: bytesToHex(cipherText),
    aesNonceHex: bytesToHex(nonce),
    aesCiphertextHex: bytesToHex(aesCiphertext),
    plaintextSha384: bytesToHex(sha384(plain)),
    recipientPkSha384: bytesToHex(sha384(recipientPublicKey)),
  };
}

export function openSealBytes(seal, recipientSecretKey, objectId) {
  const shared = ml_kem768.decapsulate(hexToBytes(seal.kemCiphertextHex), recipientSecretKey);
  const plain = gcm(shared, hexToBytes(seal.aesNonceHex), aadFor(objectId)).decrypt(hexToBytes(seal.aesCiphertextHex));
  if (bytesToHex(sha384(plain)) !== seal.plaintextSha384) throw new Error("The reading hash does not match the seal.");
  return plain;
}

export function openSeal(seal, recipientSecretKey, objectId) {
  return new TextDecoder().decode(openSealBytes(seal, recipientSecretKey, objectId));
}

export function ownerReport(reading) {
  const lines = String(reading || "").split("\n");
  const kept = [];
  for (const line of lines) {
    if (line === "") break;
    if (line.startsWith("payload-b64:")) {
      kept.push("payload: sealed binary, not shown");
      continue;
    }
    kept.push(line);
  }
  kept.push("body: not shown. The ML-KEM-768 secret opened this seal. The document was not written to a file.");
  return kept.join("\n");
}

export function rewrapSeal(seal, currentSecretKey, nextPublicKey, objectId) {
  const plain = openSeal(seal, currentSecretKey, objectId);
  const next = sealTo(plain, nextPublicKey, objectId);
  return next;
}

export function possessMessage(objectId, deskId, kemPkHex) {
  return `qv-possess@1\n${objectId}\n${deskId}\n${kemPkHex}`;
}

export function openMessage(objectId, deskId) {
  return `qv-open@1\n${objectId}\n${deskId}`;
}

export function bindMessage(deskId, wallet) {
  return `qv-bind-wallet@1\n${deskId}\n${wallet}`;
}

export function listMessage(objectId, deskId, price) {
  return `qv-list@2\n${objectId}\n${deskId}\n${price}`;
}

export function releaseMessage(objectId, deskId, buyerDesk, seal) {
  return `qv-release@1\n${objectId}\n${deskId}\n${buyerDesk}\n${seal.plaintextSha384}\n${seal.kemCiphertextHex}\n${seal.aesNonceHex}\n${seal.aesCiphertextHex}`;
}

export function openWithShared(seal, sharedSecretHex, objectId) {
  const plain = gcm(hexToBytes(sharedSecretHex), hexToBytes(seal.aesNonceHex), aadFor(objectId)).decrypt(hexToBytes(seal.aesCiphertextHex));
  return plain;
}

export function sharedSecretHex(seal, recipientSecretKey) {
  return bytesToHex(ml_kem768.decapsulate(hexToBytes(seal.kemCiphertextHex), recipientSecretKey));
}

export function acceptMessage(objectId, buyerDesk, plaintextSha384) {
  return `qv-accept@1\n${objectId}\n${buyerDesk}\n${plaintextSha384}`;
}

export function disputeMessage(objectId, buyerDesk) {
  return `qv-dispute@2\n${objectId}\n${buyerDesk}`;
}

export function ciphertextSha384(seal) {
  return bytesToHex(sha384(text.encode(`${seal.kemCiphertextHex}\n${seal.aesNonceHex}\n${seal.aesCiphertextHex}`)));
}

export function pqStatement(fields) {
  return [
    "qv-pq-wrap@1",
    fields.objectId,
    fields.owner,
    fields.plaintextSha384,
    fields.ciphertextSha384,
    fields.kemPkSha384,
    fields.payTx || "",
  ].join("\n");
}

export function signPqWrap(fields, dsaSkHex) {
  const statement = pqStatement(fields);
  const bytes = text.encode(statement);
  const slh = slh_dsa_sha2_128f.keygen();
  return {
    schema: "qv-pq-wrap@1",
    statement,
    algorithm: "ML-KEM-768+AES-256-GCM",
    signatures: "ML-DSA-65+SLH-DSA-SHA2-128f",
    mldsa: bytesToHex(ml_dsa65.sign(bytes, hexToBytes(dsaSkHex))),
    slh: bytesToHex(slh_dsa_sha2_128f.sign(bytes, slh.secretKey)),
    slhPk: bytesToHex(slh.publicKey),
    ciphertextSha384: fields.ciphertextSha384,
    kemPkSha384: fields.kemPkSha384,
    payTx: fields.payTx || "",
  };
}

export function verifyPqWrap(wrap, dsaPkHex) {
  try {
    if (wrap?.schema !== "qv-pq-wrap@1" || typeof wrap.statement !== "string") return false;
    const bytes = text.encode(wrap.statement);
    const dsaOk = ml_dsa65.verify(hexToBytes(wrap.mldsa), bytes, hexToBytes(dsaPkHex)) === true;
    const slhOk = slh_dsa_sha2_128f.verify(hexToBytes(wrap.slh), bytes, hexToBytes(wrap.slhPk)) === true;
    return dsaOk && slhOk;
  } catch {
    return false;
  }
}
export function holdMessage(objectId, owner, deskId, plaintextSha384, payTx) {
  return `qv-hold@1\n${objectId}\n${owner}\n${deskId}\n${plaintextSha384}\n${payTx}`;
}

export function signDesk(message, secretKeyHex) {
  return bytesToHex(ml_dsa65.sign(text.encode(message), hexToBytes(secretKeyHex)));
}

export function verifyDesk(message, signatureHex, publicKeyHex) {
  try {
    return ml_dsa65.verify(hexToBytes(signatureHex), text.encode(message), hexToBytes(publicKeyHex)) === true;
  } catch {
    return false;
  }
}

export function kemPublicFromHex(hex) {
  const bytes = hexToBytes(hex);
  if (bytes.length !== ml_kem768.lengths.publicKey) return null;
  return bytes;
}

export function kemSecretFromHex(hex) {
  const bytes = hexToBytes(hex);
  if (bytes.length !== ml_kem768.lengths.secretKey) return null;
  return bytes;
}
