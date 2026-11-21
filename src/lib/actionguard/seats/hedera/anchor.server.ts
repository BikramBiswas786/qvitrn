/**
 * Hedera testnet writes for the Person 3 desk only.
 * This module must not import Midnight or Starknet signers.
 * Action Guard notes use schema qv-action-guard-anchor@2 on the existing topic
 * (ACTION_GUARD_TOPIC_ID, default 0.0.11345042). A new topic is not created here.
 */
import { ACTION_GUARD_SCHEMA, RAIL_SCHEMA, actionGuardTopicId } from "./schema.mjs";

export { ACTION_GUARD_SCHEMA, RAIL_SCHEMA, actionGuardTopicId };

export type HederaAnchorInput = {
  kind: string;
  seat: string;
  digest: string;
  label: string;
  units: bigint;
  live: boolean;
  note?: Record<string, unknown>;
};

export type HederaAnchorResult = {
  ok: boolean;
  chain: "hedera";
  kind: string;
  seat: string;
  digest: string;
  detail: string;
  tx?: string;
  url?: string;
  dryRun?: boolean;
  sequence?: string;
  topicId?: string;
};

/**
 * Upper bound on what one topic message may cost the desk operator, in tinybar.
 * Recent submits on this operator charged 0.0068–0.0155 HBAR. 0.03 HBAR leaves room and
 * stops a single press from ever offering 2 HBAR. Override with HEDERA_TOPIC_MAX_FEE_TINYBAR.
 */
function topicMaxFeeTinybar() {
  const n = Number(process.env.HEDERA_TOPIC_MAX_FEE_TINYBAR || "");
  return Number.isInteger(n) && n > 0 && n <= 100_000_000 ? n : 3_000_000;
}

function transactionUrl(id: string) {
  const [account, rest] = id.split("@");
  const [secs, nanos] = (rest || "").split(".");
  return rest ? `https://hashscan.io/testnet/transaction/${account}-${secs}-${nanos}` : `https://hashscan.io/testnet/transaction/${id}`;
}

export async function anchorHedera(input: HederaAnchorInput): Promise<HederaAnchorResult> {
  const topic = actionGuardTopicId();
  const base = { chain: "hedera" as const, kind: input.kind, seat: input.seat, digest: input.digest, topicId: topic };
  const message = input.note || {
    v: RAIL_SCHEMA,
    chain: "hedera",
    seat: input.seat,
    kind: input.kind,
    digest: input.digest,
    amount: input.units.toString(),
    label: input.label.slice(0, 80),
  };
  if (!input.live) {
    return {
      ...base,
      ok: true,
      dryRun: true,
      detail: `Dry run on Hedera testnet topic ${topic} for ${input.label}. No topic message was submitted.`,
    };
  }
  const op = process.env.HEDERA_OPERATOR_ID || "0.0.10015230";
  const key = (process.env.HEDERA_OPERATOR_KEY ?? "").replace(/^0x/, "").trim();
  if (!key) return { ...base, ok: false, detail: "Hedera operator key is not set on the server." };
  const sdk = await import("@hiero-ledger/sdk");
  const client = sdk.Client.forTestnet();
  try {
    client.setOperator(sdk.AccountId.fromString(op), sdk.PrivateKey.fromStringECDSA(key));
    client.setDefaultMaxTransactionFee(sdk.Hbar.fromTinybars(topicMaxFeeTinybar()));
    const encoded = JSON.stringify(message);
    if (Buffer.byteLength(encoded, "utf8") > 1024) {
      return { ...base, ok: false, detail: "Action Guard anchor record exceeds the Hedera topic message limit." };
    }
    const tx = await new sdk.TopicMessageSubmitTransaction().setTopicId(topic).setMessage(encoded).execute(client);
    const done = await tx.getReceipt(client);
    const id = tx.transactionId.toString();
    const url = transactionUrl(id);
    const sequence = done.topicSequenceNumber?.toString() || "";
    if (done.status.toString() !== "SUCCESS") {
      return { ...base, ok: false, tx: id, url, sequence, detail: `Hedera status ${done.status.toString()}.` };
    }
    return {
      ...base,
      ok: true,
      tx: id,
      url,
      sequence,
      detail: `Hedera testnet topic ${topic} sequence ${sequence || "unread"} records ${input.units.toString()} raw unit(s) for ${input.label}. The desk account paid the fee.`,
    };
  } finally {
    client.close();
  }
}
