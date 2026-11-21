// @ts-nocheck
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, randomBytes } from "@noble/hashes/utils.js";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { ml_kem768 } from "@noble/post-quantum/ml-kem.js";
import { slh_dsa_sha2_128s } from "@noble/post-quantum/slh-dsa.js";
import { hex, wotsKeygen, wotsSign, wotsVerify } from "./wots.mjs";

const te = new TextEncoder();

function concat(parts) {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

function frame(bytes) {
  const len = new Uint8Array(4);
  new DataView(len.buffer).setUint32(0, bytes.length);
  return concat([len, bytes]);
}

function equal(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i];
  return diff === 0;
}

function fromHex(text) {
  const out = new Uint8Array(text.length / 2);
  for (let i = 0; i < out.length; i += 1) out[i] = Number.parseInt(text.slice(i * 2, i * 2 + 2), 16);
  return out;
}

/** Statement covers both signature families and the KEM ciphertext. */
export function epochStatement(message, mldsaPk, mldsaSig, slhPk, slhSig, kemPk, kemCt) {
  return sha256(
    concat([
      te.encode("qvitrn/midnight-epoch@1"),
      frame(message),
      frame(mldsaPk),
      frame(mldsaSig),
      frame(slhPk),
      frame(slhSig),
      frame(kemPk),
      frame(kemCt),
    ]),
  );
}

/**
 * Dual-family epoch seal.
 * Forge requires breaking ML-DSA and SLH-DSA.
 * Read the wrapped key requires the ML-KEM secret from this epoch.
 * The WOTS chain is the relation Midnight's SHA-256 circuit can recompute.
 * Not a new hardness assumption. Not a claim against AGI.
 */
export function epochSeal(text) {
  const message = te.encode(text);
  const lattice = ml_dsa65.keygen(randomBytes(32));
  const hashBased = slh_dsa_sha2_128s.keygen(randomBytes(48));
  const kem = ml_kem768.keygen(randomBytes(64));
  const mldsaSig = ml_dsa65.sign(message, lattice.secretKey, { extraEntropy: false });
  const slhSig = slh_dsa_sha2_128s.sign(message, hashBased.secretKey);
  const wrapped = ml_kem768.encapsulate(kem.publicKey);
  const opened = ml_kem768.decapsulate(wrapped.cipherText, kem.secretKey);
  if (!equal(opened, wrapped.sharedSecret)) throw new Error("KEM round-trip failed.");
  const statement = epochStatement(
    message,
    lattice.publicKey,
    mldsaSig,
    hashBased.publicKey,
    slhSig,
    kem.publicKey,
    wrapped.cipherText,
  );
  const wots = wotsKeygen();
  const signed = wotsSign(statement, wots.secret);
  const checked = wotsVerify(statement, signed.signature, wots.publicChains);
  const publicSeal = {
    v: "qvitrn/midnight-epoch@1",
    message: text,
    statement: hex(statement),
    mlDsa65: {
      verified: ml_dsa65.verify(mldsaSig, message, lattice.publicKey) === true,
      publicKey: hex(lattice.publicKey),
      signature: hex(mldsaSig),
      signatureBytes: mldsaSig.length,
    },
    slhDsaSha2_128s: {
      verified: slh_dsa_sha2_128s.verify(slhSig, message, hashBased.publicKey) === true,
      publicKey: hex(hashBased.publicKey),
      signature: hex(slhSig),
      signatureBytes: slhSig.length,
    },
    mlKem768: {
      publicKey: hex(kem.publicKey),
      cipherText: hex(wrapped.cipherText),
      sharedSecretSha256: hex(sha256(wrapped.sharedSecret)),
      publicKeyBytes: kem.publicKey.length,
      cipherTextBytes: wrapped.cipherText.length,
    },
    wots: {
      verified: checked.ok,
      hashes: checked.hashes,
      reason: checked.reason,
      publicRoot: hex(wots.publicRoot),
      publicChains: wots.publicChains.map(hex),
      signature: signed.signature.map(hex),
    },
    claims: {
      is: "Two NIST families plus a KEM wrap plus a one-time hash chain. Fresh keys each cut.",
      isNot: "Not a new primitive. Not proof an AGI cannot attack the implementation. Not a Midnight transaction.",
    },
  };
  return {
    publicSeal,
    live: {
      kemSecret: kem.secretKey,
      sharedSecret: wrapped.sharedSecret,
    },
  };
}

export function epochCheck(seal, live, mutate) {
  const message = te.encode(seal.message);
  const mldsaPk = fromHex(seal.mlDsa65.publicKey);
  const mldsaSig = fromHex(seal.mlDsa65.signature);
  const slhPk = fromHex(seal.slhDsaSha2_128s.publicKey);
  const slhSig = fromHex(seal.slhDsaSha2_128s.signature);
  const kemPk = fromHex(seal.mlKem768.publicKey);
  const kemCt = fromHex(seal.mlKem768.cipherText);
  const chains = seal.wots.publicChains.map(fromHex);
  const signature = seal.wots.signature.map((row) => fromHex(row));
  if (mutate === "lattice") mldsaSig[0] ^= 0xff;
  if (mutate === "slh") slhSig[0] ^= 0xff;
  if (mutate === "wots") signature[0][0] ^= 0xff;
  if (mutate === "kem") kemCt[0] ^= 0xff;
  const statement = epochStatement(message, mldsaPk, mldsaSig, slhPk, slhSig, kemPk, kemCt);
  const opened = live ? ml_kem768.decapsulate(kemCt, live.kemSecret) : null;
  const kemMatch = opened ? equal(opened, live.sharedSecret) : false;
  const wots = wotsVerify(
    mutate === "wots" ? epochStatement(message, mldsaPk, fromHex(seal.mlDsa65.signature), slhPk, slhSig, kemPk, fromHex(seal.mlKem768.cipherText)) : statement,
    signature,
    chains,
  );
  return {
    mlDsa65: ml_dsa65.verify(mldsaSig, message, mldsaPk) === true,
    slhDsaSha2_128s: slh_dsa_sha2_128s.verify(slhSig, message, slhPk) === true,
    mlKem768: kemMatch,
    wots: wots.ok,
    wotsReason: wots.reason,
  };
}

/** Re-check a downloaded public seal. The KEM secret is not in the file. */
export function epochPublicCheck(seal) {
  const message = te.encode(seal.message);
  const mldsaPk = fromHex(seal.mlDsa65.publicKey);
  const mldsaSig = fromHex(seal.mlDsa65.signature);
  const slhPk = fromHex(seal.slhDsaSha2_128s.publicKey);
  const slhSig = fromHex(seal.slhDsaSha2_128s.signature);
  const kemPk = fromHex(seal.mlKem768.publicKey);
  const kemCt = fromHex(seal.mlKem768.cipherText);
  const statement = epochStatement(message, mldsaPk, mldsaSig, slhPk, slhSig, kemPk, kemCt);
  const wots = wotsVerify(statement, seal.wots.signature.map(fromHex), seal.wots.publicChains.map(fromHex));
  return {
    statementMatches: hex(statement) === seal.statement,
    mlDsa65: ml_dsa65.verify(mldsaSig, message, mldsaPk) === true,
    slhDsaSha2_128s: slh_dsa_sha2_128s.verify(slhSig, message, slhPk) === true,
    wots: wots.ok,
    wotsReason: wots.reason,
    kem: "ciphertext is inside the statement. The secret is not in this file, so the wrap cannot be opened here.",
  };
}

export { bytesToHex };
