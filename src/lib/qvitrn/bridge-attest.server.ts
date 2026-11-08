import { OPERATOR_ID, TOPIC_ID } from "./constants";
import {
  BRIDGE_ATTEST_HONESTY,
  BRIDGE_ATTEST_SCHEMA,
  bridgeHashOf,
  validateBridgePayload,
  verifyBridgeAttestSignature,
  type BridgeAttestPayload,
  type BridgeChain,
} from "./bridge-attest";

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

export async function fetchForeignHeader(chain: BridgeChain): Promise<
  | { ok: true; payload: BridgeAttestPayload }
  | { ok: false; detail: string }
> {
  try {
    if (chain === "ethereum-sepolia") {
      const rpc = process.env.SEPOLIA_RPC_URL || "https://ethereum-sepolia-rpc.publicnode.com";
      const res = await fetch(rpc, {
        method: "POST",
        headers: { "content-type": "application/json", "User-Agent": "qvitrn-bridge/1" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_getBlockByNumber", params: ["finalized", false] }),
      });
      if (!res.ok) return { ok: false, detail: `Sepolia RPC HTTP ${res.status}` };
      const body = (await res.json()) as { result?: { number?: string; hash?: string }; error?: { message?: string } };
      if (!body.result?.hash || !body.result?.number) {
        return { ok: false, detail: body.error?.message ?? "Sepolia finalized block missing." };
      }
      const height = parseInt(body.result.number, 16);
      const check = validateBridgePayload({
        chain,
        height,
        blockHash: body.result.hash,
        observedAt: new Date().toISOString(),
        source: rpc,
      });
      return check.ok ? { ok: true, payload: check.payload } : check;
    }

    // Bitcoin testnet via public Blockstream API (block hash at tip).
    const base = process.env.BTC_TESTNET_API || "https://blockstream.info/testnet/api";
    const tipRes = await fetch(`${base}/blocks/tip/hash`, {
      headers: { Accept: "text/plain", "User-Agent": "qvitrn-bridge/1" },
    });
    if (!tipRes.ok) return { ok: false, detail: `BTC testnet tip HTTP ${tipRes.status}` };
    const tipHash = (await tipRes.text()).trim().toLowerCase();
    const blockRes = await fetch(`${base}/block/${tipHash}`, {
      headers: { Accept: "application/json", "User-Agent": "qvitrn-bridge/1" },
    });
    if (!blockRes.ok) return { ok: false, detail: `BTC testnet block HTTP ${blockRes.status}` };
    const block = (await blockRes.json()) as { height?: number; id?: string };
    const check = validateBridgePayload({
      chain,
      height: Number(block.height ?? 0),
      blockHash: String(block.id ?? tipHash),
      observedAt: new Date().toISOString(),
      source: base,
    });
    return check.ok ? { ok: true, payload: check.payload } : check;
  } catch (err) {
    return { ok: false, detail: String(err instanceof Error ? err.message : err).slice(0, 240) };
  }
}

export async function anchorBridgeAttest(input: {
  payload: BridgeAttestPayload;
  signatureHex: string;
  pkHex: string;
  threshold?: boolean;
  t?: number;
  n?: number;
  active?: number[];
  roundsRoot?: string;
  label?: string;
}): Promise<
  | {
      ok: true;
      topicSequence: string;
      topicTx: string;
      messageHash: string;
      honesty: string;
      detail: string;
    }
  | { ok: false; detail: string }
> {
  const verified = verifyBridgeAttestSignature({
    payload: input.payload,
    signatureHex: input.signatureHex,
    pkHex: input.pkHex,
    threshold: input.threshold,
    t: input.t,
    n: input.n,
  });
  if (!verified.ok) return verified;
  if (!operatorKeyHex()) return { ok: false, detail: "The operator key is not loaded." };

  const note: Record<string, unknown> = {
    v: BRIDGE_ATTEST_SCHEMA,
    chain: input.payload.chain,
    height: input.payload.height,
    blockHash: input.payload.blockHash,
    observedAt: input.payload.observedAt,
    source: String(input.payload.source).slice(0, 80),
    messageHash: verified.messageHash,
    pkHexPrefix: input.pkHex.slice(0, 16),
    threshold: Boolean(input.threshold),
    t: input.t ?? null,
    n: input.n ?? null,
    active: input.active ?? null,
    roundsRoot: input.roundsRoot ?? null,
    label: input.label ?? "desk-held test key",
    honesty: "bridge-pq-attest-desk",
  };
  let message = JSON.stringify(note);
  if (Buffer.byteLength(message) > 1024) {
    delete note.source;
    delete note.roundsRoot;
    message = JSON.stringify(note);
  }
  if (Buffer.byteLength(message) > 1024) {
    return { ok: false, detail: "Attest note exceeds HCS 1024-byte limit." };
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
      return {
        ok: true as const,
        topicSequence: topicReceipt.topicSequenceNumber
          ? topicReceipt.topicSequenceNumber.toString()
          : "",
        topicTx: topicSubmit.transactionId.toString(),
        messageHash: verified.messageHash,
        honesty: BRIDGE_ATTEST_HONESTY,
        detail: `Anchored ${input.payload.chain} height ${input.payload.height}.`,
      };
    });
  } catch (err) {
    return { ok: false, detail: String(err instanceof Error ? err.message : err).slice(0, 280) };
  }
}

export async function readBridgeAttest(sequence: string): Promise<
  | {
      ok: true;
      sequence: number;
      chain: string;
      height: number;
      blockHash: string;
      messageHash: string;
      threshold: boolean;
      label: string;
      detail: string;
    }
  | { ok: false; detail: string }
> {
  if (!/^[1-9][0-9]{0,9}$/.test(sequence)) return { ok: false, detail: "Sequence must be a topic number." };
  try {
    const response = await fetch(`${MIRROR}/topics/${TOPIC_ID}/messages/${sequence}`, {
      headers: { Accept: "application/json", "User-Agent": "qvitrn-bridge/1" },
    });
    if (!response.ok) return { ok: false, detail: `Mirror HTTP ${response.status}` };
    const row = (await response.json()) as { sequence_number: number; message: string };
    const note = JSON.parse(Buffer.from(row.message, "base64").toString("utf8")) as Record<string, unknown>;
    if (note.v !== BRIDGE_ATTEST_SCHEMA) return { ok: false, detail: "Not a bridge-attest note." };
    return {
      ok: true,
      sequence: row.sequence_number,
      chain: String(note.chain ?? ""),
      height: Number(note.height ?? 0),
      blockHash: String(note.blockHash ?? ""),
      messageHash: String(note.messageHash ?? ""),
      threshold: note.threshold === true,
      label: String(note.label ?? ""),
      detail: "Bridge PQ attestation on the mirror.",
    };
  } catch (err) {
    return { ok: false, detail: String(err instanceof Error ? err.message : err).slice(0, 200) };
  }
}

export { bridgeHashOf };
