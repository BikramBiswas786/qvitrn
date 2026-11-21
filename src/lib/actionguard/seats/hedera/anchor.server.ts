/**
 * Hedera testnet writes for the Person 3 desk only.
 * This module must not import Midnight or Starknet signers.
 * Action Guard notes use schema qv-action-guard-anchor@2 on the existing topic
 * (ACTION_GUARD_TOPIC_ID, default 0.0.11345042). A new topic is not created here.
 * Every signature goes through the operator-signer boundary (external signer first).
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
  /** One-time nonce from the Hedera gate. Written into the record so a replay is visible. */
  nonce?: string;
  /** The allowed account whose session asked for this write. */
  writer?: string;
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

export function transactionUrl(id: string) {
  const [account, rest] = id.split("@");
  const [secs, nanos] = (rest || "").split(".");
  return rest ? `https://hashscan.io/testnet/transaction/${account}-${secs}-${nanos}` : `https://hashscan.io/testnet/transaction/${id}`;
}

export function railRecord(input: HederaAnchorInput, at = new Date()) {
  return {
    v: RAIL_SCHEMA,
    chain: "hedera",
    seat: "3",
    kind: input.kind,
    digest: input.digest,
    amount: input.units.toString(),
    label: input.label.slice(0, 80),
    ...(input.nonce ? { nonce: input.nonce.slice(0, 96) } : {}),
    ...(input.writer ? { by: input.writer } : {}),
    ts: at.toISOString(),
  };
}

export async function anchorHedera(input: HederaAnchorInput): Promise<HederaAnchorResult> {
  const topic = actionGuardTopicId();
  const base = { chain: "hedera" as const, kind: input.kind, seat: "3", digest: input.digest, topicId: topic };
  const message = input.note || railRecord(input);
  if (!input.live) {
    return {
      ...base,
      ok: true,
      dryRun: true,
      detail: `Dry run on Hedera testnet topic ${topic} for ${input.label.slice(0, 80)}. No topic message was submitted.`,
    };
  }
  const encoded = JSON.stringify(message);
  if (Buffer.byteLength(encoded, "utf8") > 1024) {
    return { ...base, ok: false, detail: "Hedera anchor record exceeds the 1024-byte topic message limit." };
  }
  const { submitTopicMessage } = await import("@/lib/qvitrn/operator-signer.server");
  const sent = await submitTopicMessage(encoded, { topicId: topic, maxFeeHbar: topicMaxFeeTinybar() / 100_000_000 });
  if (!sent.ok) {
    console.error("[hedera-rail] topic submit refused:", sent.detail.slice(0, 200));
    return { ...base, ok: false, detail: "The Hedera testnet did not accept this topic message. Nothing else was changed." };
  }
  const url = transactionUrl(sent.tx);
  const sequence = sent.sequence || "";
  return {
    ...base,
    ok: true,
    tx: sent.tx,
    url,
    sequence,
    detail: `Hedera testnet topic ${topic} sequence ${sequence || "unread"} records ${input.units.toString()} raw unit(s) for ${input.label.slice(0, 80)}. The desk account paid the fee.`,
  };
}
