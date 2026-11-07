import { sha384 } from "@noble/hashes/sha2.js";
import { toHex, utf8 } from "./bytes";

export function sha384Hex(data: Uint8Array): string {
  return toHex(sha384(data));
}

export function sha384Text(value: string): string {
  return sha384Hex(utf8(value));
}

export function consumeCanonical(sequence: string, digest: string): string {
  return `q-vitrn/consume@1\n${sequence}\n${digest}`;
}
