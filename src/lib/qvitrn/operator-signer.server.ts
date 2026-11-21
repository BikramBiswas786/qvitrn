/**
 * Sole boundary for operator signing.
 *
 * Preference order:
 * 1. HEDERA_SIGNER_URL — HTTP desk-held external signer (key not in this process).
 * 2. HEDERA_OPERATOR_KEY — local env (documented Stage 1 caveat when still present on Vercel).
 *
 * Never uses AWS KMS ECDSA_SHA_256. Hedera transaction bodies are signed with secp256k1.
 */
import { OPERATOR_ID, TOPIC_ID } from "./constants";

export type TopicSubmitResult =
  | { ok: true; sequence: string | null; tx: string; bytes: number; via: "external-signer" | "local-env" }
  | { ok: false; detail: string };

function operatorKey(): string {
  return (process.env.HEDERA_OPERATOR_KEY ?? "").replace(/^0x/, "").trim();
}

export function operatorKeyInEnv(): boolean {
  return Boolean(operatorKey());
}

export function externalSignerConfigured(): boolean {
  return Boolean(process.env.HEDERA_SIGNER_URL?.trim());
}

export function operatorReady(): boolean {
  return Boolean(process.env.HEDERA_OPERATOR_ID || OPERATOR_ID) && (externalSignerConfigured() || operatorKeyInEnv());
}

const TOPIC_RE = /^0\.0\.[1-9][0-9]{0,9}$/;

/**
 * Submit a topic message. Prefers the external signer when configured.
 * The external signer writes the main topic only; another topic uses the local key.
 */
export async function submitTopicMessage(message: string, opts: { topicId?: string; maxFeeHbar?: number } = {}): Promise<TopicSubmitResult> {
  const bytes = Buffer.byteLength(message);
  if (bytes > 1024) return { ok: false, detail: `message too long: ${bytes}` };
  const topicId = opts.topicId ?? TOPIC_ID;
  if (!TOPIC_RE.test(topicId)) return { ok: false, detail: "topic id is not valid" };
  const maxFee = Math.min(5, Math.max(0.01, opts.maxFeeHbar ?? 5));

  const signerUrl = process.env.HEDERA_SIGNER_URL?.replace(/\/$/, "").trim();
  if (signerUrl && topicId === TOPIC_ID) {
    try {
      const headers: Record<string, string> = { "content-type": "application/json" };
      const token = process.env.SIGNER_TOKEN?.trim();
      if (token) headers.authorization = `Bearer ${token}`;
      const res = await fetch(`${signerUrl}/submit-topic`, {
        method: "POST",
        headers,
        body: JSON.stringify({ message }),
        signal: AbortSignal.timeout(20_000),
      });
      const body = (await res.json()) as { ok?: boolean; sequence?: string | null; tx?: string; detail?: string };
      if (!body.ok || !body.tx) return { ok: false, detail: body.detail ?? "external signer refused" };
      return { ok: true, sequence: body.sequence ?? null, tx: body.tx, bytes, via: "external-signer" };
    } catch (err) {
      const msg = err instanceof Error ? err.message.slice(0, 200) : "signer unreachable";
      return { ok: false, detail: msg };
    }
  }

  const hex = operatorKey();
  if (!hex) return { ok: false, detail: "operator key unset and no HEDERA_SIGNER_URL" };

  try {
    const sdk = await import("@hiero-ledger/sdk");
    const client = sdk.Client.forTestnet();
    client.setOperator(
      sdk.AccountId.fromString(process.env.HEDERA_OPERATOR_ID || OPERATOR_ID),
      sdk.PrivateKey.fromStringECDSA(hex),
    );
    client.setDefaultMaxTransactionFee(new sdk.Hbar(maxFee));
    try {
      const tx = await new sdk.TopicMessageSubmitTransaction()
        .setTopicId(topicId)
        .setMessage(message)
        .execute(client);
      const receipt = await tx.getReceipt(client);
      if (receipt.status.toString() !== "SUCCESS") {
        return { ok: false, detail: receipt.status.toString() };
      }
      return {
        ok: true,
        sequence: receipt.topicSequenceNumber ? receipt.topicSequenceNumber.toString() : null,
        tx: tx.transactionId.toString(),
        bytes,
        via: "local-env",
      };
    } finally {
      client.close();
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message.slice(0, 200) : "submit failed";
    return { ok: false, detail: msg };
  }
}

/** Open a Hedera client with the local operator key (file create, transfers). External signer does not cover these yet. */
export async function withLocalOperatorClient<T>(
  fn: (sdk: typeof import("@hiero-ledger/sdk"), client: InstanceType<(typeof import("@hiero-ledger/sdk"))["Client"]>) => Promise<T>,
): Promise<T> {
  const hex = operatorKey();
  if (!hex) throw new Error("HEDERA_OPERATOR_KEY required for local client operations");
  const sdk = await import("@hiero-ledger/sdk");
  const client = sdk.Client.forTestnet();
  client.setOperator(
    sdk.AccountId.fromString(process.env.HEDERA_OPERATOR_ID || OPERATOR_ID),
    sdk.PrivateKey.fromStringECDSA(hex),
  );
  client.setDefaultMaxTransactionFee(new sdk.Hbar(5));
  try {
    return await fn(sdk, client);
  } finally {
    client.close();
  }
}
