import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { OPERATOR_ID, TOKEN_ID, TOPIC_ID } from "./constants";
import { splitRoyalty90_10 } from "./jobbatch";
import {
  JOBBATCH_STARK_HONESTY,
  JOBBATCH_STARK_SCHEMA,
  foldSha256Merkle,
  starkLeavesOf,
} from "./jobbatch-stark";

const ACCOUNT = /^0\.0\.[1-9][0-9]{0,9}$/;
const HEX64 = /^[0-9a-f]{64}$/;
const MIRROR = "https://testnet.mirrornode.hedera.com/api/v1";

function operatorKeyHex(): string {
  return (process.env.HEDERA_OPERATOR_KEY ?? "").replace(/^0x/, "").trim();
}

function cliPath(): string {
  return process.env.QVITRN_JOBBATCH_STARK_BIN
    ?? join(process.cwd(), "scripts/bin/qvitrn-jobbatch-stark");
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

export function verifyStarkReceiptFile(receiptPath: string):
  | { ok: true; pqSound: true; n: number; rootHex: string; imageIdHex: string; detail: string }
  | { ok: false; detail: string } {
  const bin = cliPath();
  if (!existsSync(bin)) {
    return {
      ok: false,
      detail: `Native verifier missing at ${bin}. Build: cargo build --release -p host in native/jobbatch-stark/jobbatch-merkle. Offline: scripts/bin/qvitrn-jobbatch-stark verify <receipt.bin>`,
    };
  }
  if (!existsSync(receiptPath)) return { ok: false, detail: "receipt.bin not found." };
  const run = spawnSync(bin, ["verify", receiptPath], { encoding: "utf8", maxBuffer: 4 * 1024 * 1024 });
  if (run.status !== 0) {
    return { ok: false, detail: `STARK verify failed: ${(run.stderr || run.stdout || "").slice(0, 240)}` };
  }
  try {
    const out = JSON.parse(run.stdout) as {
      ok?: boolean;
      pqSound?: boolean;
      n?: number;
      rootHex?: string;
      imageIdHex?: string;
      detail?: string;
    };
    if (!out.ok || out.pqSound !== true || !out.rootHex || !HEX64.test(out.rootHex)) {
      return { ok: false, detail: "Verifier JSON missing pqSound STARK fields." };
    }
    return {
      ok: true,
      pqSound: true,
      n: Number(out.n ?? 0),
      rootHex: out.rootHex,
      imageIdHex: String(out.imageIdHex ?? ""),
      detail: out.detail ?? "RISC Zero STARK receipt verified.",
    };
  } catch {
    return { ok: false, detail: "Verifier did not emit JSON." };
  }
}

export async function settleStarkJobbatch(input: {
  /** utf8 job receipt materials (hashed to SHA-256 leaves inside the guest). */
  materials: string[];
  workerAccountId: string;
  dataOwnerAccountId: string;
  gross?: number;
  /** Path to a prebuilt RISC Zero receipt.bin (proved on the box). */
  receiptPath: string;
  journalHex?: string;
  imageIdHex?: string;
  execute?: boolean;
}): Promise<
  | {
      ok: true;
      pqSound: true;
      rootHex: string;
      journalHex: string | null;
      imageIdHex: string;
      n: number;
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
  if (!ACCOUNT.test(input.workerAccountId) || !ACCOUNT.test(input.dataOwnerAccountId)) {
    return { ok: false, detail: "worker and dataOwner account ids look like 0.0.123." };
  }
  if (input.workerAccountId === input.dataOwnerAccountId) {
    return { ok: false, detail: "worker and dataOwner must be different accounts." };
  }
  if (!Array.isArray(input.materials) || input.materials.length < 2 || input.materials.length > 64) {
    return { ok: false, detail: "Need 2–64 job receipt materials." };
  }

  const verified = verifyStarkReceiptFile(input.receiptPath);
  if (!verified.ok) return verified;
  if (verified.n !== input.materials.length) {
    return { ok: false, detail: `Receipt n=${verified.n} does not match materials length ${input.materials.length}.` };
  }

  // Cross-check independent SHA-256 Merkle root against journal.
  const leaves = starkLeavesOf(input.materials);
  const hostRoot = foldSha256Merkle(leaves);
  if (hostRoot !== verified.rootHex) {
    return { ok: false, detail: "Host SHA-256 Merkle root does not match STARK journal rootHex." };
  }

  const gross = input.gross ?? input.materials.length;
  const split = splitRoyalty90_10(gross);
  if (!split.ok) return split;

  if (input.execute === false) {
    return {
      ok: true,
      pqSound: true,
      rootHex: verified.rootHex,
      journalHex: input.journalHex ?? null,
      imageIdHex: verified.imageIdHex || (input.imageIdHex ?? ""),
      n: verified.n,
      worker: split.worker,
      dataOwner: split.dataOwner,
      gross: split.gross,
      topicSequence: null,
      topicTx: null,
      settleTx: null,
      honesty: JOBBATCH_STARK_HONESTY,
      detail: "STARK verified. Preview only — pass execute:true to anchor and settle.",
    };
  }
  if (!operatorKeyHex()) return { ok: false, detail: "The operator key is not loaded." };

  const anchor = {
    v: JOBBATCH_STARK_SCHEMA,
    rootHex: verified.rootHex,
    journalHex: (input.journalHex ?? "").slice(0, 128),
    imageIdHex: (verified.imageIdHex || input.imageIdHex || "").slice(0, 64),
    n: verified.n,
    workerAccountId: input.workerAccountId,
    dataOwnerAccountId: input.dataOwnerAccountId,
    workerAmount: split.worker,
    dataOwnerAmount: split.dataOwner,
    tokenId: TOKEN_ID,
    pqSound: true as const,
    scheme: "risc0-stark-merkle-batch" as const,
    honesty: "risc0-stark-no-groth16",
  };
  let message = JSON.stringify(anchor);
  if (Buffer.byteLength(message) > 1024) {
    delete (anchor as { journalHex?: string }).journalHex;
    message = JSON.stringify(anchor);
  }
  if (Buffer.byteLength(message) > 1024) {
    return { ok: false, detail: "STARK anchor exceeds HCS 1024-byte limit." };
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
        .addTokenTransfer(sdk.TokenId.fromString(TOKEN_ID), sdk.AccountId.fromString(OPERATOR_ID), -split.gross)
        .addTokenTransfer(
          sdk.TokenId.fromString(TOKEN_ID),
          sdk.AccountId.fromString(input.workerAccountId),
          split.worker,
        )
        .addTokenTransfer(
          sdk.TokenId.fromString(TOKEN_ID),
          sdk.AccountId.fromString(input.dataOwnerAccountId),
          split.dataOwner,
        )
        .setTransactionMemo(`jbstark:${verified.rootHex.slice(0, 24)}`);
      const settled = await transfer.execute(client as never);
      const settleReceipt = await settled.getReceipt(client as never);
      if (settleReceipt.status.toString() !== "SUCCESS") {
        return { ok: false, detail: `Royalty settle failed: ${settleReceipt.status.toString()}` };
      }
      return {
        ok: true as const,
        pqSound: true as const,
        rootHex: verified.rootHex,
        journalHex: input.journalHex ?? null,
        imageIdHex: verified.imageIdHex || (input.imageIdHex ?? ""),
        n: verified.n,
        worker: split.worker,
        dataOwner: split.dataOwner,
        gross: split.gross,
        topicSequence,
        topicTx,
        settleTx: settled.transactionId.toString(),
        honesty: JOBBATCH_STARK_HONESTY,
        detail: "STARK verified; anchored journal root on HCS; settled 90/10 royalties.",
      };
    });
  } catch (err) {
    return { ok: false, detail: String(err instanceof Error ? err.message : err).slice(0, 280) };
  }
}

export async function readStarkJobbatch(sequence: string): Promise<
  | {
      ok: true;
      sequence: number;
      rootHex: string;
      n: number;
      pqSound: boolean;
      scheme: string;
      honesty: string;
      detail: string;
    }
  | { ok: false; detail: string }
> {
  if (!/^[1-9][0-9]{0,9}$/.test(sequence)) return { ok: false, detail: "Sequence must be a topic number." };
  try {
    const response = await fetch(`${MIRROR}/topics/${TOPIC_ID}/messages/${sequence}`, {
      headers: { Accept: "application/json", "User-Agent": "qvitrn-jobbatch-stark/1" },
    });
    if (!response.ok) return { ok: false, detail: `Mirror HTTP ${response.status}` };
    const row = (await response.json()) as { sequence_number: number; message: string };
    const note = JSON.parse(Buffer.from(row.message, "base64").toString("utf8")) as Record<string, unknown>;
    if (note.v !== JOBBATCH_STARK_SCHEMA) return { ok: false, detail: "Not a jobbatch-stark anchor." };
    return {
      ok: true,
      sequence: row.sequence_number,
      rootHex: String(note.rootHex ?? ""),
      n: Number(note.n ?? 0),
      pqSound: note.pqSound === true,
      scheme: String(note.scheme ?? ""),
      honesty: String(note.honesty ?? ""),
      detail: note.pqSound === true
        ? "PQ-sound STARK jobbatch anchor on the mirror."
        : "Jobbatch-stark note without pqSound flag.",
    };
  } catch (err) {
    return { ok: false, detail: String(err instanceof Error ? err.message : err).slice(0, 200) };
  }
}

