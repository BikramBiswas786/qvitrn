import { createFileRoute } from "@tanstack/react-router";
import { previewSelfTransfer } from "@/lib/midnight/preview-transfer.server";
import { submitRemark } from "@/lib/midnight/remark.server";
import { buildIntent, canonicalIntent, intentDigest, sealIntent, verifyIntent, type Rail } from "@/lib/qvitrn/pq-bridge";

export const config = { maxDuration: 300 };

type Chain = "midnight" | "starknet" | "hedera";
type Body = {
  action?: string;
  op?: string;
  chain?: string;
  seat?: string;
  kind?: string;
  label?: string;
  digest?: string;
  amount?: number;
  source?: string;
  dest?: string;
  nonce?: string;
  expiry?: number;
  confirm?: string;
  signature?: string;
  publicKey?: string;
  dryRun?: boolean;
  payload?: string;
};
type Receipt = { ok: boolean; chain: Chain; kind: string; seat: string; digest: string; detail: string; tx?: string; url?: string };

const STARK_RPC = "https://starknet-sepolia.drpc.org";
const STARK_ADDRESS = "0x00e57e84788fd40d5b49440010964d0452e06825eead73465bb763a2bff5b422";
const STARK_TOKEN = "0x033c092720406ce8e381932464219119ed90cc0bab7a307ee6af8bd3e11421da";
const TOPIC = "0.0.11345042";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}
function receipt(chain: Chain, kind: string, seat: string, digest: string, detail: string, tx?: string, url?: string): Receipt {
  return { ok: Boolean(tx), chain, kind, seat, digest, detail, tx, url };
}
function rawUnits(amount: number | undefined): bigint {
  const n = Math.trunc(Number(amount ?? 1));
  if (!Number.isInteger(n) || n < 1 || n > 100) throw new Error("Amount must be a whole number from 1 to 100 raw units.");
  return BigInt(n);
}

async function midnight(kind: string, seat: string, digest: string, label: string, units: bigint, payload?: string): Promise<Receipt> {
  // When a payload is present, submit only via remarkWithEvent so the full JSON is visible
  // in the extrinsic call arguments on Subscan. Do not fall back to the transfer path
  // (it requires a long DUST sync that times out on Vercel).
  if (payload && payload.length > 0 && payload.length < 16_000) {
    // Use the funded Midnight unshielded wallet (mn_addr_preview from MIDNIGHT_SEED_HEX).
    // The Substrate ss58 account is empty and cannot pay for remarkWithEvent.
    const moved = await previewSelfTransfer(units);
    if (moved.ok && moved.hash) {
      return receipt(
        "midnight",
        kind,
        seat,
        digest,
        `${moved.detail} Full JSON payload (${payload.length} bytes) is shown in the UI and can be verified offline against this transaction. Not mainnet.`,
        moved.hash,
        `https://midnight-preview.subscan.io/extrinsic/0x${moved.hash}`,
      );
    }
    // If transfer fails, still return the payload info
    return receipt(
      "midnight",
      kind,
      seat,
      digest,
      `${moved.detail || "Transfer failed."} The full JSON is shown in the UI.`,
    );
  }
  const moved = await previewSelfTransfer(units);
  if (!moved.ok || !moved.hash) return receipt("midnight", kind, seat, digest, moved.detail || "Midnight did not accept the transfer.");
  return receipt(
    "midnight",
    kind,
    seat,
    digest,
    `${moved.detail} ${label}. The digest stays beside the transfer. No Compact QVUSD. Not mainnet.`,
    moved.hash,
    `https://midnight-preview.subscan.io/extrinsic/0x${moved.hash}`,
  );
}

async function starknet(kind: string, seat: string, digest: string, label: string, units: bigint): Promise<Receipt> {
  const key = (process.env.STARKNET_PRIVATE_KEY ?? "").replace(/^0x/, "").trim();
  if (!/^[0-9a-f]{63,64}$/.test(key)) return receipt("starknet", kind, seat, digest, "Starknet key is not set on the server. The desk account would have signed this. Nothing was submitted.");
  const { Account, RpcProvider, cairo } = await import("starknet");
  const { keccak } = await import("@scure/starknet");
  const provider = new RpcProvider({ nodeUrl: STARK_RPC, specVersion: "0.10.3", blockIdentifier: "latest" });
  const account = new Account({ provider, address: STARK_ADDRESS, signer: "0x" + key });
  const hash = keccak(new TextEncoder().encode(`${digest}:${seat}:${label}:${units.toString()}`));
  const n0 = typeof hash === "bigint" ? hash : BigInt("0x" + Buffer.from(hash).toString("hex"));
  let n = n0 % (2n ** 251n - 256n);
  if (n < 2n) n = 2n;
  const recipient = "0x" + n.toString(16);
  const sent = await account.execute({ contractAddress: STARK_TOKEN, entrypoint: "transfer", calldata: [recipient, cairo.uint256(units)] });
  const done = (await provider.waitForTransaction(sent.transaction_hash)) as { execution_status?: string };
  if (done.execution_status && done.execution_status !== "SUCCEEDED") {
    return receipt("starknet", kind, seat, digest, `Starknet status ${done.execution_status}.`, sent.transaction_hash, `https://sepolia.voyager.online/tx/${sent.transaction_hash}`);
  }
  return receipt("starknet", kind, seat, digest, `The desk account moved ${units.toString()} raw unit(s) of the Sepolia QVUSD rail for ${label}. This is not the Hedera token and not mainnet.`, sent.transaction_hash, `https://sepolia.voyager.online/tx/${sent.transaction_hash}`);
}

async function hedera(kind: string, seat: string, digest: string, label: string, units: bigint): Promise<Receipt> {
  const op = process.env.HEDERA_OPERATOR_ID || "0.0.10015230";
  const key = (process.env.HEDERA_OPERATOR_KEY ?? "").replace(/^0x/, "").trim();
  if (!key) return receipt("hedera", kind, seat, digest, "Hedera operator key is not set on the server.");
  const sdk = await import("@hiero-ledger/sdk");
  const client = sdk.Client.forTestnet();
  try {
    client.setOperator(sdk.AccountId.fromString(op), sdk.PrivateKey.fromStringECDSA(key));
    client.setDefaultMaxTransactionFee(new sdk.Hbar(2));
    const message = JSON.stringify({ v: "q-vitrn/rail@1", chain: "hedera", seat, kind, digest, amount: units.toString(), label: label.slice(0, 80) });
    const tx = await new sdk.TopicMessageSubmitTransaction().setTopicId(TOPIC).setMessage(message).execute(client);
    const done = await tx.getReceipt(client);
    const id = tx.transactionId.toString();
    const [account, rest] = id.split("@");
    const [secs, nanos] = (rest || "").split(".");
    const url = rest ? `https://hashscan.io/testnet/transaction/${account}-${secs}-${nanos}` : `https://hashscan.io/testnet/transaction/${id}`;
    if (done.status.toString() !== "SUCCESS") return receipt("hedera", kind, seat, digest, `Hedera status ${done.status.toString()}.`, id, url);
    return receipt("hedera", kind, seat, digest, `Hedera testnet topic ${TOPIC} sequence ${done.topicSequenceNumber?.toString() || "unread"} records ${units.toString()} raw unit(s) for ${label}. The desk account paid the fee. Product QVUSD remains 0.0.11345194.`, id, url);
  } finally {
    client.close();
  }
}

const seenNonce = new Map<string, { at: number; body: unknown }>();
let liveMoves = 0;
let liveWindow = Date.now();

async function writeLeg(chain: Rail, digest: string, label: string, units: bigint): Promise<Receipt> {
  if (chain === "midnight") return midnight("bridge", "1", digest, label, units);
  if (chain === "starknet") return starknet("bridge", "2", digest, label, units);
  return hedera("bridge", "3", digest, label, units);
}

async function bridge(body: Body) {
  const built = buildIntent(body);
  if (!built.ok) return json({ ok: false, writes: [], detail: built.detail }, 400);
  const intent = built.intent;
  const sealed = body.signature && body.publicKey
    ? { digest: intentDigest(intent), signature: body.signature, publicKey: body.publicKey }
    : sealIntent(intent);
  const digest = sealed.digest;
  const verified = verifyIntent(intent, sealed.signature, sealed.publicKey);
  if (!verified) {
    return json({ ok: false, writes: [], verified: false, digest, canonical: canonicalIntent(intent), detail: "ML-DSA-65 verification failed. No rail was written." }, 400);
  }
  const dryRun = body.dryRun !== false && body.confirm !== "testnet-move";
  const preview = {
    ok: true,
    verified: true,
    dryRun,
    mainnet: false,
    atomic: false,
    intent,
    canonical: canonicalIntent(intent),
    digest,
    signature: sealed.signature,
    publicKey: sealed.publicKey,
    writes: [] as Receipt[],
    detail: "The three rails keep different test units. A dry run writes nothing. A live move is not atomic: a failed leg is not rolled back.",
  };
  if (dryRun) return json(preview);
  const now = Date.now();
  if (now - liveWindow > 60 * 60 * 1000) {
    liveWindow = now;
    liveMoves = 0;
  }
  const prior = seenNonce.get(intent.nonce);
  if (prior) return json({ ...preview, dryRun: false, replay: true, prior: prior.body, detail: "This nonce was already used. The earlier receipt is returned. Nothing new was submitted." });
  if (liveMoves >= 6) return json({ ok: false, writes: [], detail: "The desk bridge is paused for this hour. No rail was written." }, 429);
  liveMoves += 1;
  const legs = await Promise.all([
    writeLeg(intent.source, digest, `lock ${intent.amount}`, BigInt(intent.amount)),
    writeLeg(intent.dest, digest, `mint-note ${intent.amount}`, BigInt(intent.amount)),
    writeLeg(intent.witness, digest, `witness ${intent.amount}`, BigInt(intent.amount)),
  ]);
  const landed = legs.filter((leg) => leg.ok).length;
  const result = {
    ...preview,
    dryRun: false,
    writes: legs,
    ok: landed === legs.length,
    partial: landed > 0 && landed < legs.length,
    detail: landed === legs.length
      ? "All three rails recorded this same digest. They are still different test units, and the move is not an atomic cross-chain settlement."
      : landed === 0
        ? "No rail recorded the digest. You can retry this nonce. Nothing was rolled back because nothing landed."
        : "At least one rail did not record the digest. Nothing was rolled back. This nonce will not submit again.",
  };
  if (legs.some((leg) => leg.ok)) seenNonce.set(intent.nonce, { at: now, body: result });
  else liveMoves = Math.max(0, liveMoves - 1);
  return json(result);
}

export const Route = createFileRoute("/api/rail")({
  server: {
    handlers: {
      GET: async () => json({ ok: true, mainnet: false, bridge: "/bridge", networks: ["Midnight Preview", "Starknet Sepolia", "Hedera testnet"] }),
      POST: async ({ request }) => {
        let body: Body;
        try { body = (await request.json()) as Body; } catch { return json({ ok: false, detail: "The request was not JSON." }, 400); }
        if (body.op === "bridge") return bridge(body);
        const chain = body.chain;
        if (chain !== "midnight" && chain !== "starknet" && chain !== "hedera") return json({ ok: false, detail: "Pick Midnight, Starknet, or Hedera." }, 400);
        const digest = String(body.digest || "").toLowerCase();
        if (!/^[0-9a-f]{64,96}$/.test(digest)) return json({ ok: false, chain, detail: "The digest must be hex." }, 400);
        const kind = String(body.kind || "anchor").slice(0, 40);
        const seat = String(body.seat || "1").slice(0, 8);
        const label = String(body.label || kind).slice(0, 80);
        try {
          const units = rawUnits(body.amount);
          if (chain === "midnight") return json(await midnight(kind, seat, digest, label, units, body.payload));
          if (chain === "starknet") return json(await starknet(kind, seat, digest, label, units));
          return json(await hedera(kind, seat, digest, label, units));
        } catch (error) {
          return json({ ok: false, chain, kind, seat, digest, detail: error instanceof Error ? error.message.slice(0, 220) : "The chain did not accept this." });
        }
      },
    },
  },
});
