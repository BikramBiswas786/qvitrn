import { bytesToHex, hexToBytes } from "@noble/hashes/utils.js";

export function utf8(value: string): Uint8Array {
  return new TextEncoder().encode(value);
}

export function toHex(bytes: Uint8Array): string {
  return bytesToHex(bytes);
}

export function fromHex(hex: string): Uint8Array {
  return hexToBytes(hex.replace(/^0x/, ""));
}

export { bytesToHex, hexToBytes };
