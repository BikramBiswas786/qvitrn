/**
 * The Hedera seat signer. TESTNET ONLY.
 *
 * This is main's Hedera seat signer (formerly inline in anchor.server.ts), moved into one function
 * so both seat endpoints use it. Reads HEDERA_OPERATOR_ID / HEDERA_OPERATOR_KEY and
 * HEDERA_TOPIC_MAX_FEE_TINYBAR. Never the external HEDERA_SIGNER_URL or another chain's key.
 * It submits one message to the seat topic (ACTION_GUARD_TOPIC_ID) with a hard fee cap,
 * and is reached only from this seat's gated endpoints (see boundary.test.mjs).
 * The key value is never logged or returned.
 */
import { ENV, maxFeeTinybar, seatOperatorId, seatTopicId } from "./config.mjs";

export type SeatTopicResult =
  | { ok: true; sequence: string | null; tx: string; bytes: number }
  | { ok: false; detail: string };

function seatOperatorKey(): string {
  return (process.env[ENV.operatorKey] ?? "").replace(/^0x/, "").trim();
}

export function seatSignerReady(): boolean {
  return Boolean(seatOperatorKey());
}

/** Submit one message to the seat topic. Refuses any other topic. */
export async function submitSeatTopicMessage(message: string, topicId = seatTopicId()): Promise<SeatTopicResult> {
  const bytes = Buffer.byteLength(message, "utf8");
  if (bytes > 1024) return { ok: false, detail: `message too long: ${bytes}` };
  if (topicId !== seatTopicId()) return { ok: false, detail: "the Hedera seat writes its own topic only" };
  const hex = seatOperatorKey();
  if (!hex) return { ok: false, detail: `${ENV.operatorKey} is not set` };
  try {
    const sdk = await import("@hiero-ledger/sdk");
    const client = sdk.Client.forTestnet();
    try {
      client.setOperator(sdk.AccountId.fromString(seatOperatorId()), sdk.PrivateKey.fromStringECDSA(hex));
      client.setDefaultMaxTransactionFee(sdk.Hbar.fromTinybars(maxFeeTinybar()));
      const tx = await new sdk.TopicMessageSubmitTransaction()
        .setTopicId(topicId)
        .setMessage(message)
        .setMaxTransactionFee(sdk.Hbar.fromTinybars(maxFeeTinybar()))
        .execute(client);
      const receipt = await tx.getReceipt(client);
      if (receipt.status.toString() !== "SUCCESS") return { ok: false, detail: receipt.status.toString() };
      return { ok: true, sequence: receipt.topicSequenceNumber ? receipt.topicSequenceNumber.toString() : null, tx: tx.transactionId.toString(), bytes };
    } finally {
      client.close();
    }
  } catch (err) {
    return { ok: false, detail: err instanceof Error ? err.message.slice(0, 200).replace(/[0-9a-f]{40,}/gi, "[hex]") : "submit failed" };
  }
}
