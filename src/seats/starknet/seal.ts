/**
 * Person 2 browser seal: one fresh ML-DSA-65 key signs the SHA-384 of the input.
 * Nothing here talks to a chain. The statement is SHA-256 of the canonical public JSON,
 * which is the digest an optional Sepolia record carries.
 */
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { sha256, sha384 } from "@noble/hashes/sha2.js";
import { bytesToHex, hexToBytes } from "@noble/hashes/utils.js";

export const STARKNET_SEAL_SCHEMA = "qvitrn/starknet-seal@1";

export type StarknetSeal = {
  schema: typeof STARKNET_SEAL_SCHEMA;
  kind: string;
  label: string;
  sha384: string;
  publicKey: string;
  signature: string;
  statement: string;
  createdAt: string;
};

function signedBytes(kind: string, label: string, digest: string) {
  return new TextEncoder().encode([STARKNET_SEAL_SCHEMA, kind, label, digest].join("\n"));
}

function statementOf(seal: Omit<StarknetSeal, "statement">) {
  const canonical = JSON.stringify([seal.schema, seal.kind, seal.label, seal.sha384, seal.publicKey, seal.signature]);
  return bytesToHex(sha256(new TextEncoder().encode(canonical)));
}

export function sealBytes(kind: string, label: string, bytes: Uint8Array): StarknetSeal {
  const digest = bytesToHex(sha384(bytes));
  const seed = crypto.getRandomValues(new Uint8Array(32));
  const keys = ml_dsa65.keygen(seed);
  const signature = ml_dsa65.sign(signedBytes(kind, label, digest), keys.secretKey);
  const base = {
    schema: STARKNET_SEAL_SCHEMA,
    kind,
    label,
    sha384: digest,
    publicKey: bytesToHex(keys.publicKey),
    signature: bytesToHex(signature),
    createdAt: new Date().toISOString(),
  } as const;
  return { ...base, statement: statementOf(base) };
}

export function checkSeal(raw: string): { ok: boolean; detail: string } {
  try {
    const seal = JSON.parse(raw) as StarknetSeal;
    if (seal.schema !== STARKNET_SEAL_SCHEMA) return { ok: false, detail: `Not a ${STARKNET_SEAL_SCHEMA} file.` };
    const good = ml_dsa65.verify(hexToBytes(seal.signature), signedBytes(seal.kind, seal.label, seal.sha384), hexToBytes(seal.publicKey));
    if (!good) return { ok: false, detail: "ML-DSA-65 signature rejected." };
    if (statementOf(seal) !== seal.statement) return { ok: false, detail: "Signature verified, but the statement does not match the file." };
    return { ok: true, detail: `ML-DSA-65 verified. Statement ${seal.statement}. Compare it with the first Approval value in the Sepolia record the desk made for it.` };
  } catch {
    return { ok: false, detail: "That is not a seal file." };
  }
}
