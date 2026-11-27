import { gcm } from "@noble/ciphers/aes.js";
import { sha256, sha384 } from "@noble/hashes/sha2.js";
import { bytesToHex, hexToBytes } from "@noble/hashes/utils.js";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { ml_kem768 } from "@noble/post-quantum/ml-kem.js";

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

export function disputeMessage(objectId, buyerDesk, sharedHex) {
  return `qv-dispute@1\n${objectId}\n${buyerDesk}\n${sharedHex}`;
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
