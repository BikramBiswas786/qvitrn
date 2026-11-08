import { CUSTODY_TOPIC_ID, OPERATOR_ID, TOPIC_ID } from "./constants";
import {
  CUSTODY_HONESTY,
  CUSTODY_PACK_SCHEMA,
  CUSTODY_ROOT_SCHEMA,
  packRootOf,
  validatePackShape,
  type CustodyPack,
  type CustodySequenceRef,
} from "./custody";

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

export async function fetchTopicMessage(
  topicId: string,
  sequence: number,
): Promise<{ ok: true; sequence: number; note: Record<string, unknown>; consensusTimestamp: string } | { ok: false; detail: string }> {
  try {
    const response = await fetch(`${MIRROR}/topics/${topicId}/messages/${sequence}`, {
      headers: { Accept: "application/json", "User-Agent": "qvitrn-custody/1" },
    });
    if (!response.ok) return { ok: false, detail: `Mirror HTTP ${response.status} for ${topicId}/${sequence}` };
    const row = (await response.json()) as {
      sequence_number: number;
      message: string;
      consensus_timestamp: string;
    };
    const note = JSON.parse(Buffer.from(row.message, "base64").toString("utf8")) as Record<string, unknown>;
    return {
      ok: true,
      sequence: row.sequence_number,
      note,
      consensusTimestamp: row.consensus_timestamp,
    };
  } catch (err) {
    return { ok: false, detail: String(err instanceof Error ? err.message : err).slice(0, 200) };
  }
}

export function buildCustodyPack(input: {
  assetAccountId: string;
  policy: Record<string, unknown>;
  sequences: CustodySequenceRef[];
  schedules?: { scheduleId: string; status?: string; tx?: string }[];
  threshold?: CustodyPack["threshold"];
  label?: string;
  tokenId?: string;
}): { ok: true; pack: CustodyPack; packRoot: string } | { ok: false; detail: string } {
  const pack: CustodyPack = {
    v: CUSTODY_PACK_SCHEMA,
    label: input.label ?? "desk-held test key",
    assetAccountId: input.assetAccountId,
    tokenId: input.tokenId ?? "0.0.11345194",
    policy: input.policy,
    threshold: input.threshold,
    sequences: input.sequences,
    schedules: input.schedules ?? [],
    primaryTopicId: TOPIC_ID,
    custodyTopicId: CUSTODY_TOPIC_ID,
    createdAt: new Date().toISOString(),
  };
  const shape = validatePackShape(pack);
  if (!shape.ok) return shape;
  return { ok: true, pack, packRoot: packRootOf(pack) };
}

export async function anchorCustodyPack(input: {
  pack: CustodyPack;
}): Promise<
  | {
      ok: true;
      packRoot: string;
      custodySequence: string;
      custodyTx: string;
      primarySequence: string | null;
      primaryTx: string | null;
      honesty: string;
      detail: string;
    }
  | { ok: false; detail: string }
> {
  const shape = validatePackShape(input.pack);
  if (!shape.ok) return shape;
  if (!operatorKeyHex()) return { ok: false, detail: "The operator key is not loaded." };
  const packRoot = packRootOf(input.pack);

  try {
    return await withOperatorClient(async (sdk, client) => {
      // Full pack (may be large) — store compact root+index on custody topic; slim digest on primary.
      const custodyNote = {
        v: CUSTODY_ROOT_SCHEMA,
        packRoot,
        assetAccountId: input.pack.assetAccountId,
        sequenceCount: input.pack.sequences.length,
        scheduleCount: input.pack.schedules.length,
        thresholdLevel: input.pack.threshold?.level ?? null,
        label: input.pack.label,
        honesty: "custody-pack-root",
      };
      const custodyMsg = JSON.stringify(custodyNote);
      if (Buffer.byteLength(custodyMsg) > 1024) throw new Error("Custody root note exceeds 1024 bytes.");
      const custodySubmit = await new sdk.TopicMessageSubmitTransaction()
        .setTopicId(CUSTODY_TOPIC_ID)
        .setMessage(custodyMsg)
        .execute(client as never);
      const custodyReceipt = await custodySubmit.getReceipt(client as never);

      // Cross-link on primary topic
      const primaryNote = {
        v: CUSTODY_ROOT_SCHEMA,
        packRoot,
        custodyTopicId: CUSTODY_TOPIC_ID,
        custodySequence: custodyReceipt.topicSequenceNumber
          ? Number(custodyReceipt.topicSequenceNumber.toString())
          : null,
        assetAccountId: input.pack.assetAccountId,
        honesty: "custody-pack-crosslink",
      };
      const primarySubmit = await new sdk.TopicMessageSubmitTransaction()
        .setTopicId(TOPIC_ID)
        .setMessage(JSON.stringify(primaryNote))
        .execute(client as never);
      const primaryReceipt = await primarySubmit.getReceipt(client as never);

      return {
        ok: true as const,
        packRoot,
        custodySequence: custodyReceipt.topicSequenceNumber
          ? custodyReceipt.topicSequenceNumber.toString()
          : "",
        custodyTx: custodySubmit.transactionId.toString(),
        primarySequence: primaryReceipt.topicSequenceNumber
          ? primaryReceipt.topicSequenceNumber.toString()
          : null,
        primaryTx: primarySubmit.transactionId.toString(),
        honesty: CUSTODY_HONESTY,
        detail: "Pack root anchored on custody topic and cross-linked on primary topic.",
      };
    });
  } catch (err) {
    return { ok: false, detail: String(err instanceof Error ? err.message : err).slice(0, 280) };
  }
}

/** Re-fetch every sequence from the mirror and recompute the pack root. */
export async function verifyCustodyPack(input: {
  pack: CustodyPack;
  expectedRoot?: string;
}): Promise<
  | {
      ok: true;
      packRoot: string;
      checked: { topicId: string; sequence: number; v: string | null; ok: boolean }[];
      detail: string;
    }
  | { ok: false; detail: string; checked?: unknown }
> {
  const shape = validatePackShape(input.pack);
  if (!shape.ok) return shape;
  const packRoot = packRootOf(input.pack);
  if (input.expectedRoot && input.expectedRoot !== packRoot) {
    return { ok: false, detail: "Pack root does not match expectedRoot." };
  }
  const checked: { topicId: string; sequence: number; v: string | null; ok: boolean }[] = [];
  for (const ref of input.pack.sequences) {
    const row = await fetchTopicMessage(ref.topicId, ref.sequence);
    if (!row.ok) {
      checked.push({ topicId: ref.topicId, sequence: ref.sequence, v: null, ok: false });
      return { ok: false, detail: row.detail, checked };
    }
    const v = typeof row.note.v === "string" ? row.note.v : null;
    const ok = !ref.v || ref.v === v;
    checked.push({ topicId: ref.topicId, sequence: ref.sequence, v, ok });
    if (!ok) {
      return {
        ok: false,
        detail: `Sequence ${ref.topicId}/${ref.sequence} expected v=${ref.v}, got ${v}.`,
        checked,
      };
    }
  }
  return {
    ok: true,
    packRoot,
    checked,
    detail: `Verified ${checked.length} mirror messages; pack root ${packRoot.slice(0, 16)}…`,
  };
}

export async function readCustodyRoot(sequence: string, topicId = CUSTODY_TOPIC_ID): Promise<
  | { ok: true; sequence: number; packRoot: string; note: Record<string, unknown>; detail: string }
  | { ok: false; detail: string }
> {
  if (!/^[1-9][0-9]{0,9}$/.test(sequence)) return { ok: false, detail: "Sequence must be a topic number." };
  const row = await fetchTopicMessage(topicId, Number(sequence));
  if (!row.ok) return row;
  if (row.note.v !== CUSTODY_ROOT_SCHEMA) return { ok: false, detail: "Not a custody-root note." };
  return {
    ok: true,
    sequence: row.sequence,
    packRoot: String(row.note.packRoot ?? ""),
    note: row.note,
    detail: "Custody pack root on the mirror.",
  };
}
