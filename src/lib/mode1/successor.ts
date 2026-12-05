import { createHash } from "node:crypto";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";

export const EXIT_LABEL = "qvitrn-mode1-exit-v1";
const PUBLIC_BYTES = 1952;
const SECRET_BYTES = 4032;

export type Successor = {
  publicKey: Uint8Array;
  secretKey: Uint8Array;
};

export function cutSuccessor(): Successor {
  const seed = crypto.getRandomValues(new Uint8Array(32));
  const keys = ml_dsa65.keygen(seed);
  if (keys.publicKey.length !== PUBLIC_BYTES || keys.secretKey.length !== SECRET_BYTES) {
    throw new Error("The lattice key is not ML-DSA-65.");
  }
  return { publicKey: keys.publicKey, secretKey: keys.secretKey };
}

export function successorId(publicKey: Uint8Array): string {
  return createHash("sha256").update(publicKey).digest("hex");
}

export function packSuccessor(key: Successor): Uint8Array {
  if (key.publicKey.length !== PUBLIC_BYTES || key.secretKey.length !== SECRET_BYTES) {
    throw new Error("The lattice key is not ML-DSA-65.");
  }
  const packed = new Uint8Array(PUBLIC_BYTES + SECRET_BYTES);
  packed.set(key.publicKey, 0);
  packed.set(key.secretKey, PUBLIC_BYTES);
  return packed;
}

export function unpackSuccessor(bytes: Uint8Array): Successor {
  if (bytes.length !== PUBLIC_BYTES + SECRET_BYTES) throw new Error("The lattice key is not ML-DSA-65.");
  return { publicKey: bytes.slice(0, PUBLIC_BYTES), secretKey: bytes.slice(PUBLIC_BYTES) };
}

export function authorizeExit(input: {
  automatic: boolean;
  holderOpensCurrentLock: boolean;
  successor: Successor;
  destinationSha256: string;
}): { authorized: boolean; reason: string } {
  if (input.automatic) {
    return { authorized: false, reason: "An automatic move is an upgrade key. Nothing moved." };
  }
  if (!input.holderOpensCurrentLock) {
    return { authorized: false, reason: "The current preimage did not open the account. Nothing moved." };
  }
  if (successorId(input.successor.publicKey) !== input.destinationSha256) {
    return { authorized: false, reason: "The destination is not the lattice key sealed with this account. Nothing moved." };
  }
  const message = new TextEncoder().encode(EXIT_LABEL);
  try {
    const signature = ml_dsa65.sign(message, input.successor.secretKey, { extraEntropy: false });
    if (signature.length !== 3309 || !ml_dsa65.verify(signature, message, input.successor.publicKey)) {
      return { authorized: false, reason: "The lattice key did not sign the exit. Nothing moved." };
    }
  } catch {
    return { authorized: false, reason: "The lattice key did not sign the exit. Nothing moved." };
  }
  return {
    authorized: true,
    reason: "The holder opened the hash lock and signed the exit with the lattice key sealed beside it. The contract address changes once. The key does not. Compact cannot check this signature until the lattice opcode exists.",
  };
}
