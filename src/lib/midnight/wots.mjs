// @ts-nocheck
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, randomBytes } from "@noble/hashes/utils.js";

/** Winternitz one-time signature, the hash-chain inside SLH-DSA / SPHINCS+.
 *  n = 32, w = 16, 64 message chains + 3 checksum chains.
 *  Verification recomputes SHA-256. It does not trust a boolean witness.
 *  One signature per key. Not ML-DSA. Not a deployed Compact contract.
 */
export const WOTS = {
  id: "qvitrn/wots-sha256@1",
  n: 32,
  w: 16,
  len1: 64,
  len2: 3,
  len: 67,
};

const { n: N, w: W, len1: LEN1, len2: LEN2, len: LEN } = WOTS;

function concat(parts) {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function chainStep(value, index, step) {
  const block = new Uint8Array(3 + N);
  block[0] = 0x01;
  block[1] = index;
  block[2] = step;
  block.set(value, 3);
  return sha256(block);
}

function climb(value, index, from, steps) {
  let current = value;
  for (let i = 0; i < steps; i += 1) current = chainStep(current, index, from + i);
  return { value: current, hashes: steps };
}

function messageDigits(message) {
  if (message.length !== N) throw new Error("WOTS message must be 32 bytes.");
  const digits = new Array(LEN1);
  let acc = 0;
  let bits = 0;
  let at = 0;
  for (const byte of message) {
    acc = (acc << 8) | byte;
    bits += 8;
    while (bits >= 4 && at < LEN1) {
      bits -= 4;
      digits[at] = (acc >> bits) & 0x0f;
      at += 1;
    }
  }
  return digits;
}

function checksumDigits(digits) {
  let sum = 0;
  for (const digit of digits) sum += W - 1 - digit;
  const out = new Array(LEN2);
  for (let i = LEN2 - 1; i >= 0; i -= 1) {
    out[i] = sum % W;
    sum = Math.floor(sum / W);
  }
  return out;
}

function allDigits(message) {
  const messagePart = messageDigits(message);
  return messagePart.concat(checksumDigits(messagePart));
}

function publicRoot(chains) {
  return sha256(concat(chains));
}

export function wotsKeygen(seed = randomBytes(32)) {
  const secret = [];
  const publicChains = [];
  let hashes = 0;
  for (let i = 0; i < LEN; i += 1) {
    const start = sha256(concat([Uint8Array.of(0x00, i), seed]));
    const climbed = climb(start, i, 0, W - 1);
    secret.push(start);
    publicChains.push(climbed.value);
    hashes += climbed.hashes;
  }
  return {
    seed,
    secret,
    publicChains,
    publicRoot: publicRoot(publicChains),
    hashes,
  };
}

export function wotsSign(message, secret) {
  if (secret.length !== LEN) throw new Error("WOTS secret is not this parameter set.");
  const digits = allDigits(message);
  const signature = [];
  let hashes = 0;
  for (let i = 0; i < LEN; i += 1) {
    const climbed = climb(secret[i], i, 0, digits[i]);
    signature.push(climbed.value);
    hashes += climbed.hashes;
  }
  return { signature, digits, hashes };
}

export function wotsVerify(message, signature, publicChains) {
  if (signature.length !== LEN || publicChains.length !== LEN) {
    return { ok: false, hashes: 0, reason: "length" };
  }
  const digits = allDigits(message);
  let hashes = 0;
  for (let i = 0; i < LEN; i += 1) {
    const climbed = climb(signature[i], i, digits[i], W - 1 - digits[i]);
    hashes += climbed.hashes;
    if (!equal(climbed.value, publicChains[i])) return { ok: false, hashes, reason: `chain ${i}` };
  }
  return { ok: true, hashes, reason: "every chain reached its public head" };
}

function equal(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i];
  return diff === 0;
}

export function hex(bytes) {
  return bytesToHex(bytes);
}

export function packChains(chains) {
  return concat(chains);
}
