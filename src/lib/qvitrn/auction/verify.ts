import { createPublicKey, verify as cryptoVerify, type KeyObject } from "node:crypto";
import { hexToBytes } from "@noble/hashes/utils.js";

/** Canonical bytes a client must sign when committing an order. */
export function commitSignatureMessage(input: {
  batchHeight: number;
  commitment: string;
  account: string;
  marginRef: string;
  marginAmount: number;
}): Uint8Array {
  return new TextEncoder().encode(
    [
      "q-vitrn/auction-commit@1",
      String(input.batchHeight),
      input.commitment,
      input.account,
      input.marginRef,
      String(input.marginAmount),
    ].join("\n"),
  );
}

function ed25519SpkiFromRaw(raw32: Uint8Array): KeyObject {
  const prefix = Uint8Array.from([
    0x30, 0x2a, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x03, 0x21, 0x00,
  ]);
  const spki = new Uint8Array(prefix.length + raw32.length);
  spki.set(prefix, 0);
  spki.set(raw32, prefix.length);
  return createPublicKey({ key: Buffer.from(spki), format: "der", type: "spki" });
}

function fromHex(hex: string): Uint8Array {
  return hexToBytes(hex.replace(/^0x/, ""));
}

function loadPublicKey(publicKeyHex: string, keyAlg: "ed25519" | "ecdsa-p256"): KeyObject {
  const bytes = fromHex(publicKeyHex);
  if (keyAlg === "ed25519") {
    if (bytes.length === 32) return ed25519SpkiFromRaw(bytes);
    return createPublicKey({ key: Buffer.from(bytes), format: "der", type: "spki" });
  }
  return createPublicKey({ key: Buffer.from(bytes), format: "der", type: "spki" });
}

/**
 * Verify a Hedera-style client signature (ED25519 or ECDSA P-256) over the
 * commit canonical message. Returns false on any parse or verify failure.
 * Does not touch HEDERA_OPERATOR_KEY.
 */
export function verifyClientSignature(input: {
  publicKeyHex: string;
  signatureHex: string;
  message: Uint8Array;
  keyAlg: "ed25519" | "ecdsa-p256";
}): boolean {
  try {
    const key = loadPublicKey(input.publicKeyHex, input.keyAlg);
    const signature = Buffer.from(fromHex(input.signatureHex));
    if (input.keyAlg === "ed25519") {
      return cryptoVerify(null, Buffer.from(input.message), key, signature);
    }
    return cryptoVerify("sha256", Buffer.from(input.message), key, signature);
  } catch {
    return false;
  }
}
