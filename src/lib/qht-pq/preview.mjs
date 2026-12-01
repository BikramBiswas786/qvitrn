import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { QHT } from "../midnight/qht.mjs";

/** Change this string if you ship your own app. The Preview contract stores a hash of the 32-byte result. */
export const PREVIEW_WITNESS_DOMAIN = "qht-pq-1:preview-witness:v1:";

/**
 * 32-byte witness for the deployed Preview contract.
 * Input is the ML-DSA-65 public key, never a phrase.
 */
export function previewWitness(mlDsaPublicKey, domain = PREVIEW_WITNESS_DOMAIN) {
  if (!(mlDsaPublicKey instanceof Uint8Array) || mlDsaPublicKey.length !== 1952) {
    throw new Error("ML-DSA-65 public key must be 1952 bytes");
  }
  const prefix = new TextEncoder().encode(domain);
  const input = new Uint8Array(prefix.length + mlDsaPublicKey.length);
  input.set(prefix, 0);
  input.set(mlDsaPublicKey, prefix.length);
  const witness = sha256(input);
  return {
    witness,
    witnessHex: bytesToHex(witness),
    domain,
    contract: QHT.contractAddress,
    chainId: "midnight:preview",
  };
}
