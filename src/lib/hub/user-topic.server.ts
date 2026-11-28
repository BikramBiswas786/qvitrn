import { TOPIC_ID } from "@/lib/qvitrn/constants";

type Sdk = typeof import("@hiero-ledger/sdk");

async function onchainKey(accountId: string): Promise<string> {
  const response = await fetch(`https://testnet.mirrornode.hedera.com/api/v1/accounts/${accountId}`);
  if (!response.ok) throw new Error("That account is not on testnet.");
  const body = (await response.json()) as { key?: { key?: string } };
  return (body.key?.key || "").toLowerCase();
}

/** The visitor's account pays the topic write. The operator key is not used. */
export async function submitTopicWithKey(input: {
  accountId: string;
  keyHex: string;
  message: string;
}): Promise<{ ok: true; sequence: string; transactionId: string } | { ok: false; detail: string }> {
  const sdk: Sdk = await import("@hiero-ledger/sdk");
  const key = input.keyHex.length === 64 && !input.keyHex.startsWith("302e")
    ? tryKey(sdk, input.keyHex)
    : null;
  if (!key) return { ok: false, detail: "The wallet key could not be read." };
  const derived = key.publicKey.toStringRaw().toLowerCase();
  const live = await onchainKey(input.accountId);
  if (live && live !== derived) {
    return { ok: false, detail: "This key does not match the account on testnet. The account may have been re-keyed." };
  }
  const client = sdk.Client.forTestnet();
  client.setOperator(sdk.AccountId.fromString(input.accountId), key);
  client.setDefaultMaxTransactionFee(new sdk.Hbar(2));
  try {
    const tx = await new sdk.TopicMessageSubmitTransaction()
      .setTopicId(sdk.TopicId.fromString(TOPIC_ID))
      .setMessage(input.message)
      .execute(client);
    const receipt = await tx.getReceipt(client);
    const sequence = receipt.topicSequenceNumber?.toString() || "";
    if (receipt.status.toString() !== "SUCCESS" || !sequence) {
      return { ok: false, detail: `The topic did not accept the write (${receipt.status.toString()}).` };
    }
    return { ok: true, sequence, transactionId: tx.transactionId.toString() };
  } catch (err) {
    const message = err instanceof Error ? err.message : "The topic write failed.";
    return { ok: false, detail: message.slice(0, 240) };
  }
}

function tryKey(sdk: Sdk, hex: string) {
  try {
    return sdk.PrivateKey.fromStringECDSA(hex);
  } catch {
    return null;
  }
}

/** A shared test account pays. The key comes from HEDERA_SHARED_KEYS, not from the browser. */
export async function submitAsShared(accountId: string, message: string): Promise<{ ok: true; sequence: string; transactionId: string; payer: string } | { ok: false; detail: string }> {
  let map: Record<string, string> = {};
  try {
    map = JSON.parse(process.env.HEDERA_SHARED_KEYS || "{}") as Record<string, string>;
  } catch {
    map = {};
  }
  const keyHex = (map[accountId] || "").replace(/^0x/, "");
  if (!keyHex) {
    return { ok: false, detail: `No key is held for ${accountId}. Connect HashPack so that wallet signs, or use the desk wallet.` };
  }
  const result = await submitTopicWithKey({ accountId, keyHex, message });
  if (!result.ok) return result;
  return { ...result, payer: accountId };
}
  try {
    return sdk.PrivateKey.fromStringECDSA(hex);
  } catch {
    try {
      return sdk.PrivateKey.fromStringED25519(hex);
    } catch {
      return null;
    }
  }
}
