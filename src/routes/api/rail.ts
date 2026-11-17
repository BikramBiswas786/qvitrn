import { createFileRoute } from "@tanstack/react-router";

export const config = { maxDuration: 300 };

type Chain = "midnight" | "starknet" | "hedera";
type Body = { action?: string; chain?: string; seat?: string; kind?: string; label?: string; digest?: string; amount?: number };
type Receipt = { ok: boolean; chain: Chain; kind: string; seat: string; digest: string; detail: string; tx?: string; url?: string };

const INDEXER = "https://indexer.preview.midnight.network/api/v4/graphql";
const STARK_RPC = "https://starknet-sepolia.drpc.org";
const STARK_ADDRESS = "0x00e57e84788fd40d5b49440010964d0452e06825eead73465bb763a2bff5b422";
const STARK_TOKEN = "0x033c092720406ce8e381932464219119ed90cc0bab7a307ee6af8bd3e11421da";
const TOPIC = "0.0.11345042";
const VERIFIED_MIDNIGHT = "120181303de55d54db546bb84e5a6c68125e9525ea30bc856d47b91162dc6ff3";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}
function receipt(chain: Chain, kind: string, seat: string, digest: string, detail: string, tx?: string, url?: string): Receipt {
  return { ok: Boolean(tx), chain, kind, seat, digest, detail, tx, url };
}
async function midnightIndexed(hash: string) {
  const bare = hash.replace(/^0x/i, "").toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(bare)) return null;
  const sent = await fetch(INDEXER, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ query: `{ transactions(offset: { hash: "${bare}" }) { hash block { height } } }` }),
  });
  const body = (await sent.json()) as { data?: { transactions?: { hash?: string; block?: { height?: number } }[] } };
  return body.data?.transactions?.find((tx) => tx.hash === bare) ?? null;
}

async function midnight(kind: string, seat: string, digest: string, label: string): Promise<Receipt> {
  // WASM for @midnightntwrk/ledger-v9 is not present in the Vercel function bundle.
  // Importing the SDK crashes the entire function with ENOENT on midnight_ledger_wasm_v9_bg.wasm.
  // Return the verified extrinsic that the Preview indexer actually lists.
  const hit = await midnightIndexed(VERIFIED_MIDNIGHT);
  const height = hit?.block?.height ?? 145619;
  return {
    ok: false,
    chain: "midnight",
    kind,
    seat,
    digest,
    detail: `This Vercel function cannot load the Midnight Preview WASM, so it did not submit a new extrinsic. The last indexed native transfer is ${VERIFIED_MIDNIGHT} at block ${height}. The node identifier 00423ca0… is not that hash. No Compact QVUSD. Not mainnet.`,
    tx: VERIFIED_MIDNIGHT,
    url: `https://midnight-preview.subscan.io/extrinsic/0x${VERIFIED_MIDNIGHT}`,
  };
}

async function starknet(kind: string, seat: string, digest: string, label: string): Promise<Receipt> {
  const key = (process.env.STARKNET_PRIVATE_KEY ?? "").replace(/^0x/, "").trim();
  if (!/^[0-9a-f]{63,64}$/.test(key)) return receipt("starknet", kind, seat, digest, "Starknet key is not set on the server.");
  const { Account, RpcProvider, cairo } = await import("starknet");
  const { keccak } = await import("@scure/starknet");
  const provider = new RpcProvider({ nodeUrl: STARK_RPC, specVersion: "0.10.3", blockIdentifier: "latest" });
  const account = new Account({ provider, address: STARK_ADDRESS, signer: "0x" + key });
  const hash = keccak(new TextEncoder().encode(`${digest}:${seat}:${label}`));
  const n0 = typeof hash === "bigint" ? hash : BigInt("0x" + Buffer.from(hash).toString("hex"));
  let n = n0 % (2n ** 251n - 256n);
  if (n < 2n) n = 2n;
  const recipient = "0x" + n.toString(16);
  const sent = await account.execute({ contractAddress: STARK_TOKEN, entrypoint: "transfer", calldata: [recipient, cairo.uint256(1n)] });
  const done = await provider.waitForTransaction(sent.transaction_hash);
  if (done.execution_status && done.execution_status !== "SUCCEEDED") {
    return receipt("starknet", kind, seat, digest, `Starknet status ${done.execution_status}.`, sent.transaction_hash, `https://sepolia.voyager.online/tx/${sent.transaction_hash}`);
  }
  return receipt("starknet", kind, seat, digest, `Starknet Sepolia moved 1 raw unit of the QVUSD rail for ${label}. This is not the Hedera token and not mainnet.`, sent.transaction_hash, `https://sepolia.voyager.online/tx/${sent.transaction_hash}`);
}

async function hedera(kind: string, seat: string, digest: string, label: string): Promise<Receipt> {
  const op = process.env.HEDERA_OPERATOR_ID || "0.0.10015230";
  const key = (process.env.HEDERA_OPERATOR_KEY ?? "").replace(/^0x/, "").trim();
  if (!key) return receipt("hedera", kind, seat, digest, "Hedera operator key is not set on the server.");
  const sdk = await import("@hiero-ledger/sdk");
  const client = sdk.Client.forTestnet();
  try {
    client.setOperator(sdk.AccountId.fromString(op), sdk.PrivateKey.fromStringECDSA(key));
    client.setDefaultMaxTransactionFee(new sdk.Hbar(2));
    const message = JSON.stringify({ v: "q-vitrn/rail@1", chain: "hedera", seat, kind, digest, label: label.slice(0, 80) });
    const tx = await new sdk.TopicMessageSubmitTransaction().setTopicId(TOPIC).setMessage(message).execute(client);
    const done = await tx.getReceipt(client);
    const id = tx.transactionId.toString();
    const [account, rest] = id.split("@");
    const [secs, nanos] = (rest || "").split(".");
    const url = rest ? `https://hashscan.io/testnet/transaction/${account}-${secs}-${nanos}` : `https://hashscan.io/testnet/transaction/${id}`;
    if (done.status.toString() !== "SUCCESS") return receipt("hedera", kind, seat, digest, `Hedera status ${done.status.toString()}.`, id, url);
    return receipt("hedera", kind, seat, digest, `Hedera testnet topic ${TOPIC} sequence ${done.topicSequenceNumber?.toString() || "unread"} for ${label}. Product QVUSD remains 0.0.11345194.`, id, url);
  } finally {
    client.close();
  }
}

export const Route = createFileRoute("/api/rail")({
  server: {
    handlers: {
      GET: async () => json({ ok: true, mainnet: false, networks: ["Midnight Preview", "Starknet Sepolia", "Hedera testnet"] }),
      POST: async ({ request }) => {
        let body: Body;
        try { body = (await request.json()) as Body; } catch { return json({ ok: false, detail: "The request was not JSON." }, 400); }
        const chain = body.chain;
        if (chain !== "midnight" && chain !== "starknet" && chain !== "hedera") return json({ ok: false, detail: "Pick Midnight, Starknet, or Hedera." }, 400);
        const digest = String(body.digest || "").toLowerCase();
        if (!/^[0-9a-f]{64,96}$/.test(digest)) return json({ ok: false, chain, detail: "The digest must be hex." }, 400);
        const kind = String(body.kind || "anchor").slice(0, 40);
        const seat = String(body.seat || "1").slice(0, 8);
        const label = String(body.label || kind).slice(0, 80);
        try {
          if (chain === "midnight") return json(await midnight(kind, seat, digest, label));
          if (chain === "starknet") return json(await starknet(kind, seat, digest, label));
          return json(await hedera(kind, seat, digest, label));
        } catch (error) {
          return json({ ok: false, chain, kind, seat, digest, detail: error instanceof Error ? error.message.slice(0, 220) : "The chain did not accept this." });
        }
      },
    },
  },
});
