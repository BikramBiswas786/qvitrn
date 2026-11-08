import { sha384Hex, sha384Text } from "./hash";
import { fromHex, toHex, utf8 } from "./bytes";
import { ML_DSA_65 } from "./constants";
import { verifyMlDsa65 } from "./mldsa";

export const MIGRATE_SCHEMA = "q-vitrn/migrate@1";
export type MigrateMode = "ecdsa-mldsa65" | "threshold-2of3-mldsa65";

export const MIGRATE_MODES: { id: MigrateMode; label: string }[] = [
  { id: "ecdsa-mldsa65", label: "ecdsa-mldsa65 (default dual-sign)" },
  { id: "threshold-2of3-mldsa65", label: "threshold-2of3-mldsa65 (bind key via threshold)" },
];

export const MIGRATE_HONESTY =
  "Migration ceremony desk. An old ECDSA account proves control, binds a new ML-DSA-65 public key, and records a dual-signed receipt on HCS. Desk-held test keys only. Not a Hedera-native PQ account upgrade. Additive mode threshold-2of3-mldsa65 authorizes the bind with a 2-of-3 threshold ML-DSA-65 instead of (or in addition to) a single clerk ML-DSA.";

export type MigrateIntent = {
  v: typeof MIGRATE_SCHEMA;
  oldAccountId: string;
  oldEcdsaPkHex: string;
  newMlDsa65PkHex: string;
  nonce: string;
  boundAt: string;
};

export function migrateCanonical(intent: MigrateIntent): string {
  return [
    MIGRATE_SCHEMA,
    intent.oldAccountId,
    intent.oldEcdsaPkHex.toLowerCase(),
    intent.newMlDsa65PkHex.toLowerCase(),
    intent.nonce,
    intent.boundAt,
  ].join("\n");
}

export function migrateMessageBytes(intent: MigrateIntent): Uint8Array {
  return utf8(migrateCanonical(intent));
}

export function migrateHashOf(intent: MigrateIntent): string {
  return sha384Hex(migrateMessageBytes(intent));
}

export function validateMigrateIntent(input: {
  oldAccountId: string;
  oldEcdsaPkHex: string;
  newMlDsa65PkHex: string;
  nonce: string;
  boundAt?: string;
}): { ok: true; intent: MigrateIntent } | { ok: false; detail: string } {
  if (!/^0\.0\.[1-9][0-9]{0,9}$/.test(input.oldAccountId)) {
    return { ok: false, detail: "oldAccountId looks like 0.0.123." };
  }
  const oldEcdsaPkHex = input.oldEcdsaPkHex.replace(/^0x/, "").toLowerCase();
  // uncompressed 65-byte or compressed 33-byte hex, or raw 32-byte x-only — accept 33 or 65 byte SEC1
  if (!/^[0-9a-f]+$/.test(oldEcdsaPkHex) || ![33, 65, 64].includes(oldEcdsaPkHex.length / 2)) {
    return { ok: false, detail: "oldEcdsaPkHex must be SEC1 compressed/uncompressed or 32-byte hex." };
  }
  const newMlDsa65PkHex = input.newMlDsa65PkHex.replace(/^0x/, "").toLowerCase();
  if (!/^[0-9a-f]+$/.test(newMlDsa65PkHex) || newMlDsa65PkHex.length !== ML_DSA_65.publicKeyBytes * 2) {
    return { ok: false, detail: "newMlDsa65PkHex must be ML-DSA-65 public key hex." };
  }
  if (!/^[a-zA-Z0-9_-]{4,64}$/.test(input.nonce)) {
    return { ok: false, detail: "nonce is 4–64 letters, digits, _ or -." };
  }
  return {
    ok: true,
    intent: {
      v: MIGRATE_SCHEMA,
      oldAccountId: input.oldAccountId,
      oldEcdsaPkHex,
      newMlDsa65PkHex,
      nonce: input.nonce,
      boundAt: input.boundAt ?? new Date().toISOString(),
    },
  };
}

export function verifyMigrateMlDsa(input: {
  intent: MigrateIntent;
  mlDsaSignatureHex: string;
}): { ok: true; migrateHash: string } | { ok: false; detail: string } {
  const sig = input.mlDsaSignatureHex.replace(/^0x/, "").toLowerCase();
  if (sig.length !== ML_DSA_65.signatureBytes * 2) {
    return { ok: false, detail: "mlDsaSignatureHex wrong length." };
  }
  const ok = verifyMlDsa65(fromHex(sig), migrateMessageBytes(input.intent), fromHex(input.intent.newMlDsa65PkHex));
  if (!ok) return { ok: false, detail: "ML-DSA-65 verify failed over migrate intent." };
  return { ok: true, migrateHash: migrateHashOf(input.intent) };
}

export { toHex, fromHex, sha384Text };
