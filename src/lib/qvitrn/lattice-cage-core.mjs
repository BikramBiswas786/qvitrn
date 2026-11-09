// Plain JS shared by the Node deploy script and the TS route. Types come from lattice-cage.ts.
import { keccak_256 } from "@noble/hashes/sha3.js";
import { bytesToHex, hexToBytes } from "@noble/hashes/utils.js";

export const CAGE_SCHEMA = "q-vitrn/lattice-cage@1";

/** @param {{ toAccount: string, toEvm: string, amount: number, nonce: string | bigint, token: string }} input */
export function cageMessage(input) {
  return [
    CAGE_SCHEMA,
    `to=${input.toAccount}`,
    `evm=${String(input.toEvm).toLowerCase()}`,
    `amount=${input.amount}`,
    `nonce=${input.nonce}`,
    `token=${input.token}`,
  ].join("\n");
}

/** @param {bigint} value */
function u256(value) {
  if (value < 0n || value > (1n << 256n) - 1n) throw new Error("Value does not fit in a uint256.");
  const out = new Uint8Array(32);
  let v = value;
  for (let i = 31; i >= 0; i--) {
    out[i] = Number(v & 0xffn);
    v >>= 8n;
  }
  return out;
}

/** @param {string} evm */
function addressWord(evm) {
  const raw = hexToBytes(String(evm).replace(/^0x/, ""));
  if (raw.length !== 20) throw new Error("EVM address must be 20 bytes.");
  const out = new Uint8Array(32);
  out.set(raw, 12);
  return out;
}

/** @param {{ toEvm: string, amount: number, sigHash: Uint8Array, nonce: bigint }} input */
export function cageLeaf(input) {
  if (input.sigHash.length !== 32) throw new Error("sigHash must be 32 bytes.");
  if (!Number.isSafeInteger(input.amount) || input.amount < 0) throw new Error("Amount is not a non-negative int64.");
  const enc = new Uint8Array(128);
  enc.set(addressWord(input.toEvm), 0);
  enc.set(u256(BigInt(input.amount)), 32);
  enc.set(input.sigHash, 64);
  enc.set(u256(input.nonce), 96);
  return keccak_256(enc);
}

/** @param {Uint8Array} signature */
export function signatureHash(signature) {
  return keccak_256(signature);
}

/** @param {Uint8Array} bytes */
export function toHex(bytes) {
  return bytesToHex(bytes);
}

/** @param {string} value */
export function utf8(value) {
  return new TextEncoder().encode(value);
}
