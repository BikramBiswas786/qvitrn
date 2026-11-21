/**
 * Hedera testnet writes for the Person 3 desk only.
 * This module must not import Midnight or Starknet signers.
 * Action Guard notes use schema qv-action-guard-anchor@2 on the existing topic
 * (ACTION_GUARD_TOPIC_ID, default 0.0.11345042). A new topic is not created here.
 * Every signature goes through this seat's own signer (signer.server.ts).
 */
import { ACTION_GUARD_SCHEMA, RAIL_SCHEMA, actionGuardTopicId } from "./schema.mjs";
import { HASHSCAN_TX, HEDERA_SEAT } from "./config.mjs";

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

export function transactionUrl(id: string) {
  const [account, rest] = id.split("@");
  const [secs, nanos] = (rest || "").split(".");
  return rest ? `${HASHSCAN_TX}${account}-${secs}-${nanos}` : `${HASHSCAN_TX}${id}`;
}

export function railRecord(input: HederaAnchorInput, at = new Date()) {
  return {
    v: RAIL_SCHEMA,
    chain: "hedera",
    seat: HEDERA_SEAT,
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
  const base = { chain: "hedera" as const, kind: input.kind, seat: HEDERA_SEAT, digest: input.digest, topicId: topic };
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
  const { submitSeatTopicMessage } = await import("./signer.server");
  const sent = await submitSeatTopicMessage(encoded, topic);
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
    detail: `Hedera testnet topic ${topic} sequence ${sequence || "unread"} records ${input.units.toString()} raw unit(s) for ${input.label.slice(0, 80)}. The Hedera seat operator paid the fee.`,
  };
}
