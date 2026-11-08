import { sha384Text } from "./hash";
import { CUSTODY_TOPIC_ID, TOPIC_ID, TOKEN_ID } from "./constants";

export const CUSTODY_PACK_SCHEMA = "q-vitrn/custody-pack@1";
export const CUSTODY_ROOT_SCHEMA = "q-vitrn/custody-root@1";

export const CUSTODY_HONESTY =
  "I3 Custody evidence packs. Auditor bundle of policy, threshold ML-DSA-65 round transcripts, multi-topic HCS sequences, and schedule receipts. SHA-384 pack root anchored on the custody topic. Academic desk PoC — not a production SOC2 artifact. Desk-held test keys only.";

export type CustodySequenceRef = {
  topicId: string;
  sequence: number;
  v?: string;
};

export type CustodyPack = {
  v: typeof CUSTODY_PACK_SCHEMA;
  label: string;
  assetAccountId: string;
  tokenId: string;
  policy: Record<string, unknown>;
  threshold?: {
    level: 65;
    t: number;
    n: number;
    pkHexPrefix: string;
    active: number[];
    roundsRoot?: string;
  };
  sequences: CustodySequenceRef[];
  schedules: { scheduleId: string; status?: string; tx?: string }[];
  primaryTopicId: string;
  custodyTopicId: string;
  createdAt: string;
};

export function packCanonical(pack: CustodyPack): string {
  const seqLines = [...pack.sequences]
    .map((s) => `${s.topicId}#${s.sequence}:${s.v ?? ""}`)
    .sort();
  const schLines = [...pack.schedules]
    .map((s) => `${s.scheduleId}:${s.status ?? ""}`)
    .sort();
  return [
    CUSTODY_PACK_SCHEMA,
    `asset=${pack.assetAccountId}`,
    `tokenId=${pack.tokenId}`,
    `policy=${JSON.stringify(pack.policy)}`,
    `threshold=${pack.threshold ? JSON.stringify(pack.threshold) : "none"}`,
    ...seqLines.map((l) => `seq=${l}`),
    ...schLines.map((l) => `sch=${l}`),
    `primaryTopic=${pack.primaryTopicId}`,
    `custodyTopic=${pack.custodyTopicId}`,
    `createdAt=${pack.createdAt}`,
    `label=${pack.label}`,
  ].join("\n");
}

export function packRootOf(pack: CustodyPack): string {
  return sha384Text(packCanonical(pack));
}

export function validatePackShape(pack: CustodyPack): { ok: true } | { ok: false; detail: string } {
  if (pack.v !== CUSTODY_PACK_SCHEMA) return { ok: false, detail: "Bad pack schema." };
  if (!/^0\.0\.[1-9][0-9]{0,9}$/.test(pack.assetAccountId)) {
    return { ok: false, detail: "assetAccountId looks like 0.0.123." };
  }
  if (!Array.isArray(pack.sequences) || pack.sequences.length < 1) {
    return { ok: false, detail: "Need at least one HCS sequence ref." };
  }
  for (const s of pack.sequences) {
    if (!/^0\.0\.[1-9][0-9]{0,9}$/.test(s.topicId)) return { ok: false, detail: "Bad topicId in sequences." };
    if (!Number.isInteger(s.sequence) || s.sequence < 1) return { ok: false, detail: "Bad sequence number." };
  }
  return { ok: true };
}

export { TOPIC_ID, CUSTODY_TOPIC_ID, TOKEN_ID };

export type CustodyPackMode = "plain-root" | "mlkem768-sealed";

export const CUSTODY_PACK_MODES: { id: CustodyPackMode; label: string }[] = [
  { id: "plain-root", label: "plain-root (default)" },
  { id: "mlkem768-sealed", label: "mlkem768-sealed (encrypt pack JSON for auditor)" },
];

export const CUSTODY_SEAL_HONESTY =
  "Additive custody pack mode: ML-KEM-768 seals the full pack JSON for an auditor recipient; HCS custody topic stores only packRoot + seal digests. Default plain-root unchanged.";
