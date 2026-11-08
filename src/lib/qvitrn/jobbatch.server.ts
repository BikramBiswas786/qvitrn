import { OPERATOR_ID, TOKEN_ID, TOPIC_ID } from "./constants";
import {
  JOBBATCH_SCHEMA,
  buildJobbatchMerkle,
  splitRoyalty90_10,
  verifyJobbatchMerkle,
  type JobbatchAnchor,
} from "./jobbatch";
import { sha384Text } from "./hash";

const ACCOUNT = /^0\.0\.[1-9][0-9]{0,9}$/;
const DIGEST = /^[0-9a-f]{96}$/;
const MIRROR = "https://testnet.mirrornode.hedera.com/api/v1";

function operatorKeyHex(): string {
  return (process.env.HEDERA_OPERATOR_KEY ?? "").replace(/^0x/, "").trim();
}

function operatorReady(): boolean {
  return Boolean(operatorKeyHex());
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

export function previewJobbatch(input: {
  leaves: string[];
  workerAccountId: string;
  dataOwnerAccountId: string;
  gross?: number;
}):
  | {
      ok: true;
      root: string;
      n: number;
      ordered: { leaf: string; proof: string[] }[];
      worker: number;
      dataOwner: number;
      gross: number;
      honesty: string;
      detail: string;
    }
  | { ok: false; detail: string } {
  if (!ACCOUNT.test(input.workerAccountId) || !ACCOUNT.test(input.dataOwnerAccountId)) {
    return { ok: false, detail: "worker and dataOwner account ids look like 0.0.123." };
  }
  if (input.workerAccountId === input.dataOwnerAccountId) {
    return { ok: false, detail: "worker and dataOwner must be different accounts." };
  }
  const tree = buildJobbatchMerkle(input.leaves);
  if (!tree.ok) return tree;
  const gross = input.gross ?? input.leaves.length;
  const split = splitRoyalty90_10(gross);
  if (!split.ok) return split;
  return {
    ok: true,
    root: tree.root,
    n: input.leaves.length,
    ordered: tree.ordered,
    worker: split.worker,
    dataOwner: split.dataOwner,
    gross: split.gross,
    honesty:
      "This is a sorted-pair SHA-384 Merkle batch under q-vitrn/jobbatch@1, not a STARK / CAPSS proof. See docs/qvitrn/JOB-BATCH.md.",
    detail: "Batch tree ready. Call settle to anchor the root and pay 90/10 royalties in one HTS transfer.",
  };
}

export async function settleJobbatch(input: {
  leaves: string[];
  workerAccountId: string;
  dataOwnerAccountId: string;
  gross?: number;
  /** When false, only preview (no chain). Default true. */
  execute?: boolean;
}): Promise<
  | {
      ok: true;
      root: string;
      n: number;
      ordered: { leaf: string; proof: string[] }[];
      worker: number;
      dataOwner: number;
      gross: number;
      topicSequence: string | null;
      topicTx: string | null;
      settleTx: string | null;
      honesty: string;
      detail: string;
    }
  | { ok: false; detail: string }
> {
  const preview = previewJobbatch(input);
  if (!preview.ok) return preview;
  if (input.execute === false) {
    return {
      ...preview,
      topicSequence: null,
      topicTx: null,
      settleTx: null,
      detail: "Preview only. Pass execute:true to anchor and settle.",
    };
  }
  if (!operatorReady()) return { ok: false, detail: "The operator key is not loaded." };

  // Compact anchor: root + n + first/last leaf markers + amounts (full leaf list may exceed 1024).
  const anchor: Record<string, unknown> = {
    v: JOBBATCH_SCHEMA,
    root: preview.root,
    n: preview.n,
    leaves: input.leaves,
    workerAccountId: input.workerAccountId,
    dataOwnerAccountId: input.dataOwnerAccountId,
    workerAmount: preview.worker,
    dataOwnerAmount: preview.dataOwner,
    tokenId: TOKEN_ID,
    honesty: "merkle-batch-not-stark",
  };
  let message = JSON.stringify(anchor);
  if (Buffer.byteLength(message) > 1024) {
    // Drop full leaf list; keep root + n + sha of concatenated leaves.
    const leavesDigest = sha384OfLeaves(input.leaves);
    message = JSON.stringify({
      v: JOBBATCH_SCHEMA,
      root: preview.root,
      n: preview.n,
      leavesDigest,
      workerAccountId: input.workerAccountId,
      dataOwnerAccountId: input.dataOwnerAccountId,
      workerAmount: preview.worker,
      dataOwnerAmount: preview.dataOwner,
      tokenId: TOKEN_ID,
      honesty: "merkle-batch-not-stark",
    });
  }
  if (Buffer.byteLength(message) > 1024) {
    return { ok: false, detail: "Anchor message exceeds HCS 1024-byte limit even when compacted." };
  }

  try {
    return await withOperatorClient(async (sdk, client) => {
      const topicSubmit = await new sdk.TopicMessageSubmitTransaction()
        .setTopicId(TOPIC_ID)
        .setMessage(message)
        .execute(client as never);
      const topicReceipt = await topicSubmit.getReceipt(client as never);
      if (topicReceipt.status.toString() !== "SUCCESS") {
        return { ok: false, detail: `Topic submit failed: ${topicReceipt.status.toString()}` };
      }
      const topicSequence = topicReceipt.topicSequenceNumber
        ? topicReceipt.topicSequenceNumber.toString()
        : null;
      const topicTx = topicSubmit.transactionId.toString();

      const transfer = new sdk.TransferTransaction()
        .addTokenTransfer(sdk.TokenId.fromString(TOKEN_ID), sdk.AccountId.fromString(OPERATOR_ID), -preview.gross)
        .addTokenTransfer(
          sdk.TokenId.fromString(TOKEN_ID),
          sdk.AccountId.fromString(input.workerAccountId),
          preview.worker,
        )
        .addTokenTransfer(
          sdk.TokenId.fromString(TOKEN_ID),
          sdk.AccountId.fromString(input.dataOwnerAccountId),
          preview.dataOwner,
        )
        .setTransactionMemo(`jobbatch:${preview.root.slice(0, 32)}`);
      const settled = await transfer.execute(client as never);
      const settleReceipt = await settled.getReceipt(client as never);
      if (settleReceipt.status.toString() !== "SUCCESS") {
        return { ok: false, detail: `Royalty settle failed: ${settleReceipt.status.toString()}` };
      }

      return {
        ok: true,
        root: preview.root,
        n: preview.n,
        ordered: preview.ordered,
        worker: preview.worker,
        dataOwner: preview.dataOwner,
        gross: preview.gross,
        topicSequence,
        topicTx,
        settleTx: settled.transactionId.toString(),
        honesty: preview.honesty,
        detail: "Anchored Merkle batch root and settled 90/10 royalties in one HTS transfer.",
      };
    });
  } catch (err) {
    return { ok: false, detail: String(err instanceof Error ? err.message : err).slice(0, 280) };
  }
}

function sha384OfLeaves(leaves: string[]): string {
  return sha384Text(leaves.slice().sort().join("\n"));
}

export async function readJobbatch(sequence: string): Promise<
  | {
      ok: true;
      sequence: number;
      root: string;
      n: number;
      leaves: string[] | null;
      leavesDigest: string | null;
      workerAccountId: string;
      dataOwnerAccountId: string;
      workerAmount: number;
      dataOwnerAmount: number;
      honesty: string;
      detail: string;
    }
  | { ok: false; detail: string }
> {
  if (!/^[1-9][0-9]{0,9}$/.test(sequence)) return { ok: false, detail: "Sequence must be a topic number." };
  try {
    const response = await fetch(`${MIRROR}/topics/${TOPIC_ID}/messages/${sequence}`, {
      headers: { Accept: "application/json", "User-Agent": "qvitrn-jobbatch/1" },
    });
    if (!response.ok) return { ok: false, detail: `Mirror HTTP ${response.status}` };
    const row = (await response.json()) as { sequence_number: number; message: string };
    const note = JSON.parse(Buffer.from(row.message, "base64").toString("utf8")) as Record<string, unknown>;
    if (note.v !== JOBBATCH_SCHEMA) return { ok: false, detail: "Not a jobbatch anchor." };
    return {
      ok: true,
      sequence: row.sequence_number,
      root: String(note.root ?? ""),
      n: Number(note.n ?? 0),
      leaves: Array.isArray(note.leaves) ? note.leaves.map(String) : null,
      leavesDigest: typeof note.leavesDigest === "string" ? note.leavesDigest : null,
      workerAccountId: String(note.workerAccountId ?? ""),
      dataOwnerAccountId: String(note.dataOwnerAccountId ?? ""),
      workerAmount: Number(note.workerAmount ?? 0),
      dataOwnerAmount: Number(note.dataOwnerAmount ?? 0),
      honesty: String(note.honesty ?? ""),
      detail: "Jobbatch anchor on the mirror. Merkle batch, not a STARK.",
    };
  } catch (err) {
    return { ok: false, detail: String(err instanceof Error ? err.message : err).slice(0, 200) };
  }
}

export function inclusionProof(input: {
  leaves: string[];
  leaf: string;
}):
  | { ok: true; root: string; leaf: string; proof: string[]; detail: string }
  | { ok: false; detail: string } {
  if (!DIGEST.test(input.leaf)) return { ok: false, detail: "leaf must be SHA-384 hex." };
  const tree = buildJobbatchMerkle(input.leaves);
  if (!tree.ok) return tree;
  const row = tree.ordered.find((item) => item.leaf === input.leaf);
  if (!row) return { ok: false, detail: "leaf is not in this batch." };
  if (!verifyJobbatchMerkle(row.leaf, row.proof, tree.root)) {
    return { ok: false, detail: "Inclusion proof failed closed." };
  }
  return {
    ok: true,
    root: tree.root,
    leaf: row.leaf,
    proof: row.proof,
    detail: "Inclusion proof verifies under q-vitrn/jobbatch@1.",
  };
}

export type { JobbatchAnchor };
