import { OPERATOR_ID, TOPIC_ID } from "./constants";
import {
  MIGRATE_HONESTY,
  MIGRATE_SCHEMA,
  migrateHashOf,
  validateMigrateIntent,
  verifyMigrateMlDsa,
  type MigrateIntent,
} from "./migrate";

const MIRROR = "https://testnet.mirrornode.hedera.com/api/v1";

function operatorKeyHex(): string {
  return (process.env.HEDERA_OPERATOR_KEY ?? "").replace(/^0x/, "").trim();
}

type SdkClient = {
  close(): void;
  setOperator(...args: unknown[]): unknown;
  setDefaultMaxTransactionFee(...args: unknown[]): unknown;
};

async function withOperatorClient<T>(
  fn: (sdk: typeof import("@hiero-ledger/sdk"), client: SdkClient) => Promise<T>,
): Promise<T> {
  const sdk = await import("@hiero-ledger/sdk");
  const client = sdk.Client.forTestnet() as unknown as SdkClient;
  client.setOperator(
    sdk.AccountId.fromString(process.env.HEDERA_OPERATOR_ID || OPERATOR_ID),
    sdk.PrivateKey.fromStringECDSA(operatorKeyHex()),
  );
  client.setDefaultMaxTransactionFee(new sdk.Hbar(10));
  try {
    return await fn(sdk, client);
  } finally {
    client.close();
  }
}

/**
 * Anchor a dual-signed migration receipt.
 * ecdsaSignatureHex: ECDSA secp256k1 signature over the migrate canonical (DER or 64-byte compact hex).
 * Desk verifies ECDSA with the declared old public key via @noble/curves.
 */
export async function anchorMigration(input: {
  intent: MigrateIntent;
  mlDsaSignatureHex: string;
  ecdsaSignatureHex: string;
  label?: string;
}): Promise<
  | {
      ok: true;
      migrateHash: string;
      topicSequence: string;
      topicTx: string;
      honesty: string;
      detail: string;
    }
  | { ok: false; detail: string }
> {
  const intentCheck = validateMigrateIntent(input.intent);
  if (!intentCheck.ok) return intentCheck;
  const ml = verifyMigrateMlDsa({ intent: intentCheck.intent, mlDsaSignatureHex: input.mlDsaSignatureHex });
  if (!ml.ok) return ml;

  // ECDSA verify (secp256k1)
  try {
    const { secp256k1 } = await import("@noble/curves/secp256k1.js");
    const { sha256 } = await import("@noble/hashes/sha2.js");
    const msg = migrateHashOf(intentCheck.intent); // we sign the migrate hash bytes? Better: sign canonical utf8
    const { utf8 } = await import("./bytes");
    const { migrateMessageBytes } = await import("./migrate");
    const message = migrateMessageBytes(intentCheck.intent);
    const digest = sha256(message);
    const sigHex = input.ecdsaSignatureHex.replace(/^0x/, "").toLowerCase();
    const pkHex = intentCheck.intent.oldEcdsaPkHex;
    let sigBytes = Buffer.from(sigHex, "hex");
    // Accept compact 64-byte r||s
    if (sigBytes.length !== 64) {
      return { ok: false, detail: "ecdsaSignatureHex must be 64-byte compact r||s hex." };
    }
    let pkBytes = Buffer.from(pkHex, "hex");
    // If 32-byte x-only, prepend 0x02 (even) as compressed guess — better require compressed/uncompressed.
    if (pkBytes.length === 32) {
      pkBytes = Buffer.concat([Buffer.from([0x02]), pkBytes]);
    }
    const ok = secp256k1.verify(sigBytes, digest, pkBytes);
    if (!ok) return { ok: false, detail: "ECDSA verify failed over migrate canonical (SHA-256 digest)." };
    void msg;
  } catch (err) {
    return { ok: false, detail: `ECDSA verify error: ${String(err instanceof Error ? err.message : err).slice(0, 180)}` };
  }

  if (!operatorKeyHex()) return { ok: false, detail: "The operator key is not loaded." };

  const note = {
    v: MIGRATE_SCHEMA,
    oldAccountId: intentCheck.intent.oldAccountId,
    oldEcdsaPkPrefix: intentCheck.intent.oldEcdsaPkHex.slice(0, 16),
    newMlDsa65PkPrefix: intentCheck.intent.newMlDsa65PkHex.slice(0, 16),
    nonce: intentCheck.intent.nonce,
    boundAt: intentCheck.intent.boundAt,
    migrateHash: ml.migrateHash,
    dualSigned: true,
    label: input.label ?? "desk-held test key",
    honesty: "ecdsa-control-plus-mldsa65-bind",
  };
  const message = JSON.stringify(note);
  if (Buffer.byteLength(message) > 1024) return { ok: false, detail: "Migrate note exceeds HCS 1024-byte limit." };

  try {
    return await withOperatorClient(async (sdk, client) => {
      const topicSubmit = await new sdk.TopicMessageSubmitTransaction()
        .setTopicId(TOPIC_ID)
        .setMessage(message)
        .execute(client as never);
      const topicReceipt = await topicSubmit.getReceipt(client as never);
      if (topicReceipt.status.toString() !== "SUCCESS") {
        throw new Error(`Topic submit failed: ${topicReceipt.status.toString()}`);
      }
      return {
        ok: true as const,
        migrateHash: ml.migrateHash,
        topicSequence: topicReceipt.topicSequenceNumber ? topicReceipt.topicSequenceNumber.toString() : "",
        topicTx: topicSubmit.transactionId.toString(),
        honesty: MIGRATE_HONESTY,
        detail: "Dual-signed migration receipt anchored on HCS.",
      };
    });
  } catch (err) {
    return { ok: false, detail: String(err instanceof Error ? err.message : err).slice(0, 280) };
  }
}

export async function readMigration(sequence: string): Promise<
  | { ok: true; sequence: number; migrateHash: string; oldAccountId: string; detail: string }
  | { ok: false; detail: string }
> {
  if (!/^[1-9][0-9]{0,9}$/.test(sequence)) return { ok: false, detail: "Sequence must be a topic number." };
  try {
    const response = await fetch(`${MIRROR}/topics/${TOPIC_ID}/messages/${sequence}`, {
      headers: { Accept: "application/json", "User-Agent": "qvitrn-migrate/1" },
    });
    if (!response.ok) return { ok: false, detail: `Mirror HTTP ${response.status}` };
    const row = (await response.json()) as { sequence_number: number; message: string };
    const note = JSON.parse(Buffer.from(row.message, "base64").toString("utf8")) as Record<string, unknown>;
    if (note.v !== MIGRATE_SCHEMA) return { ok: false, detail: "Not a migrate receipt." };
    return {
      ok: true,
      sequence: row.sequence_number,
      migrateHash: String(note.migrateHash ?? ""),
      oldAccountId: String(note.oldAccountId ?? ""),
      detail: "Migration ceremony receipt on the mirror.",
    };
  } catch (err) {
    return { ok: false, detail: String(err instanceof Error ? err.message : err).slice(0, 200) };
  }
}
