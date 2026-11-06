import { OPERATOR_ID, TOKEN_ID, TOPIC_ID } from "./constants";
import { prepareJob, prepareSigned } from "./prepare";
import type { Royalty } from "./royalty";

type SdkClient = { close(): void };
type SdkReceipt = {
  status: { toString(): string };
  topicSequenceNumber: { toString(): string } | null;
  topicRunningHash: Uint8Array | null;
};
type SdkTx = {
  transactionId: { toString(): string };
  getReceipt(client: SdkClient): Promise<SdkReceipt>;
};

function operatorKey(): string {
  return (process.env.HEDERA_OPERATOR_KEY ?? "").replace(/^0x/, "").trim();
}

export function operatorReady(): boolean {
  return Boolean(process.env.HEDERA_OPERATOR_ID && operatorKey());
}

export type Settlement =
  | {
      status: "settled";
      tokenId: string;
      mintTx: string;
      transferTx: string | null;
      gross: number;
      fee: number;
      net: number;
      payee: string;
    }
  | { status: "settlement_failed"; detail: string; tokenId: string };

export type AnchorResult =
  | { status: "prepared"; reason: string; bytes: number }
  | { status: "rejected"; detail: string }
  | {
      status: "anchored";
      topicId: string;
      transactionId: string;
      sequence: string | null;
      runningHash: string | null;
      bytes: number;
      settlement: Settlement;
    }
  | { status: "submit_failed"; detail: string; transactionId?: string };

function scrub(err: unknown): string {
  const secret = operatorKey();
  let message = err instanceof Error ? err.message : "network_error";
  if (secret && message.includes(secret)) message = message.split(secret).join("[redacted]");
  return message.slice(0, 280);
}

type HederaSdk = typeof import("@hiero-ledger/sdk");

async function settleRoyalty(
  sdk: HederaSdk,
  client: InstanceType<HederaSdk["Client"]>,
  royalty: Royalty,
  payee: string,
): Promise<Settlement> {
  const { grossMicroUsd, feeMicroUsd, netMicroUsd } = royalty;
  if (grossMicroUsd === 0) {
    return {
      status: "settled",
      tokenId: TOKEN_ID,
      mintTx: "",
      transferTx: null,
      gross: 0,
      fee: 0,
      net: 0,
      payee,
    };
  }
  try {
    const minted = await new sdk.TokenMintTransaction()
      .setTokenId(TOKEN_ID)
      .setAmount(grossMicroUsd)
      .setMaxTransactionFee(new sdk.Hbar(5))
      .execute(client);
    const mintReceipt = await minted.getReceipt(client);
    if (mintReceipt.status.toString() !== "SUCCESS") {
      return { status: "settlement_failed", detail: mintReceipt.status.toString(), tokenId: TOKEN_ID };
    }
    let transferTx: string | null = null;
    if (netMicroUsd > 0) {
      const moved = await new sdk.TransferTransaction()
        .addTokenTransfer(TOKEN_ID, sdk.AccountId.fromString(process.env.HEDERA_OPERATOR_ID || OPERATOR_ID), -netMicroUsd)
        .addTokenTransfer(TOKEN_ID, sdk.AccountId.fromString(payee), netMicroUsd)
        .setMaxTransactionFee(new sdk.Hbar(5))
        .execute(client);
      const transferReceipt = await moved.getReceipt(client);
      if (transferReceipt.status.toString() !== "SUCCESS") {
        return {
          status: "settlement_failed",
          detail: `minted then transfer ${transferReceipt.status.toString()}`,
          tokenId: TOKEN_ID,
        };
      }
      transferTx = moved.transactionId.toString();
    }
    return {
      status: "settled",
      tokenId: TOKEN_ID,
      mintTx: minted.transactionId.toString(),
      transferTx,
      gross: grossMicroUsd,
      fee: feeMicroUsd,
      net: netMicroUsd,
      payee,
    };
  } catch (err) {
    return { status: "settlement_failed", detail: scrub(err), tokenId: TOKEN_ID };
  }
}

export async function submitAnchor(input: {
  intent: unknown;
  publicKeyHex: string;
  signatureHex: string;
}): Promise<AnchorResult> {
  const prepared = prepareSigned(input);
  if (!prepared.ok) return { status: "rejected", detail: prepared.detail };
  return publish(prepared.prepared);
}

export async function submitJob(input: {
  job: unknown;
  publicKeyHex: string;
  signatureHex: string;
}): Promise<AnchorResult> {
  const prepared = prepareJob(input);
  if (!prepared.ok) return { status: "rejected", detail: prepared.detail };
  return publish(prepared.prepared);
}

async function publish(prepared: {
  payeeAccountId: string;
  royalty: { grossMicroUsd: number; feeMicroUsd: number; netMicroUsd: number };
  anchorJson: string;
  anchorBytes: number;
}): Promise<AnchorResult> {
  const bytes = prepared.anchorBytes;
  if (!operatorReady()) return { status: "prepared", reason: "operator_unset", bytes };

  try {
    const sdk = await import("@hiero-ledger/sdk");
    const { bytesToHex } = await import("@noble/hashes/utils.js");
    const client = sdk.Client.forTestnet();
    client.setOperator(
      sdk.AccountId.fromString(process.env.HEDERA_OPERATOR_ID || OPERATOR_ID),
      sdk.PrivateKey.fromStringECDSA(operatorKey()),
    );
    try {
      const tx = (await new sdk.TopicMessageSubmitTransaction()
        .setTopicId(TOPIC_ID)
        .setMessage(prepared.anchorJson)
        .execute(client)) as SdkTx;
      const receipt = await tx.getReceipt(client);
      const networkStatus = receipt.status.toString();
      const transactionId = tx.transactionId.toString();
      if (networkStatus !== "SUCCESS") {
        return { status: "submit_failed", detail: networkStatus, transactionId };
      }
      const settlement = await settleRoyalty(sdk, client, prepared.royalty, prepared.payeeAccountId);
      return {
        status: "anchored",
        topicId: TOPIC_ID,
        transactionId,
        sequence: receipt.topicSequenceNumber ? receipt.topicSequenceNumber.toString() : null,
        runningHash: receipt.topicRunningHash ? bytesToHex(receipt.topicRunningHash) : null,
        bytes,
        settlement,
      };
    } finally {
      client.close();
    }
  } catch (err) {
    return { status: "submit_failed", detail: scrub(err) };
  }
}

export type DeskStatus = {
  operatorId: string;
  operatorReady: boolean;
  topicId: string;
  tokenId: string;
  network: "testnet";
  balanceHbar: string | null;
  treasuryMicroUsd: string | null;
  messages: { sequence: number; consensus: string; message: string }[];
};

export async function readDeskStatus(): Promise<DeskStatus> {
  let balanceHbar: string | null = null;
  let treasuryMicroUsd: string | null = null;
  let messages: DeskStatus["messages"] = [];
  try {
    const account = await fetch(`https://testnet.mirrornode.hedera.com/api/v1/accounts/${OPERATOR_ID}`);
    if (account.ok) {
      const body = (await account.json()) as { balance?: { balance?: number } };
      const tiny = body.balance?.balance;
      if (typeof tiny === "number") balanceHbar = (tiny / 1e8).toFixed(4);
    }
  } catch {
    balanceHbar = null;
  }
  try {
    const tokens = await fetch(
      `https://testnet.mirrornode.hedera.com/api/v1/accounts/${OPERATOR_ID}/tokens?token.id=${TOKEN_ID}&limit=1`,
    );
    if (tokens.ok) {
      const body = (await tokens.json()) as { tokens?: { balance: number }[] };
      const balance = body.tokens?.[0]?.balance;
      if (typeof balance === "number") treasuryMicroUsd = String(balance);
    }
  } catch {
    treasuryMicroUsd = null;
  }
  try {
    const topic = await fetch(
      `https://testnet.mirrornode.hedera.com/api/v1/topics/${TOPIC_ID}/messages?limit=6&order=desc`,
    );
    if (topic.ok) {
      const body = (await topic.json()) as {
        messages?: { sequence_number: number; consensus_timestamp: string; message: string }[];
      };
      messages = (body.messages ?? []).map((row) => ({
        sequence: row.sequence_number,
        consensus: row.consensus_timestamp,
        message: Buffer.from(row.message, "base64").toString("utf8"),
      }));
    }
  } catch {
    messages = [];
  }
  return {
    operatorId: OPERATOR_ID,
    operatorReady: operatorReady(),
    topicId: TOPIC_ID,
    tokenId: TOKEN_ID,
    network: "testnet",
    balanceHbar,
    treasuryMicroUsd,
    messages,
  };
}
