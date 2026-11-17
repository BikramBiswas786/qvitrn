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
  const seedHex = (process.env.MIDNIGHT_SEED_HEX ?? "").replace(/^0x/, "").trim();
  if (!/^[0-9a-f]{64}$/.test(seedHex)) {
    return receipt("midnight", kind, seat, digest, `Midnight seed is not set. Last verified Preview extrinsic is ${VERIFIED_MIDNIGHT} at block 145619. No Compact QVUSD. Not mainnet.`, VERIFIED_MIDNIGHT, `https://midnight-preview.subscan.io/extrinsic/0x${VERIFIED_MIDNIGHT}`);
  }
  try {
    const sdk = await import("@midnightntwrk/wallet-sdk");
    const ledger = await import("@midnightntwrk/ledger-v9");
    const ws = (await import("ws")).default;
    (globalThis as { WebSocket?: unknown }).WebSocket = ws;
    const seeds = sdk.WalletSeeds.fromMasterSeed(Buffer.from(seedHex, "hex"));
    const keystore = sdk.createKeystore({ kind: "schnorr", secret: seeds.unshielded }, "preview");
    const publicKey = sdk.PublicKey.fromKeyStore(keystore);
    const history = new sdk.InMemoryTransactionHistoryStorage(sdk.WalletEntrySchema, sdk.mergeWalletEntries);
    const wallet = await sdk.WalletFacade.init({
      configuration: {
        networkId: "preview",
        costParameters: { feeBlocksMargin: 5, additionalFeeOverhead: 300_000_000_000_000n },
        relayURL: new URL("wss://rpc.preview.midnight.network"),
        indexerClientConnection: { indexerHttpUrl: INDEXER, indexerWsUrl: "wss://indexer.preview.midnight.network/api/v4/graphql/ws" },
        txHistoryStorage: history,
        provers: { v9: { kind: "wasm" as const } },
      },
      shielded: async (resolved: unknown) => (await sdk.ShieldedWallet(resolved).startWithSeed(seeds.shielded)),
      unshielded: async (resolved: unknown) => (await sdk.UnshieldedWallet(resolved).startWithPublicKey(publicKey)),
      dust: async (resolved: unknown) => (await sdk.DustWallet(resolved).startWithSeed(seeds.dust)),
    });
    await wallet.start(seeds);
    await Promise.race([
      wallet.dust.waitForSyncedState(),
      new Promise((_, reject) => setTimeout(() => reject(new Error("Midnight DUST is still catching the Preview tip.")), 150_000)),
    ]);
    const recipe = await wallet.transferTransaction(
      [{ type: "unshielded", outputs: [{ amount: 1n, receiverAddress: keystore.getBech32Address(), type: ledger.nativeToken().raw }] }],
      { ttl: new Date(Date.now() + 30 * 60 * 1000), payFees: true },
    );
    const signed = await wallet.signRecipe(recipe, (data: Uint8Array) => keystore.signDataAsync(data));
    const finalized = await wallet.finalizeRecipe(signed);
    const identifiers = typeof finalized.identifiers === "function" ? [...finalized.identifiers()].map((id) => String(id).replace(/^0x/i, "")) : [];
    const submitted = await wallet.submitTransaction(finalized, "InBlock");
    const submitId = String(typeof submitted === "string" ? submitted : submitted?.txHash || "").replace(/^0x/i, "");
    const candidates = [...new Set([submitId, ...identifiers].filter(Boolean))];
    let hit: { hash?: string; block?: { height?: number } } | null = null;
    for (let i = 0; i < 12 && !hit; i += 1) {
      for (const id of candidates) {
        const sent = await fetch(INDEXER, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ query: `{ transactions(offset: { identifier: "${id}" }) { hash block { height } } }` }) });
        const body = await sent.json() as { data?: { transactions?: { hash?: string; block?: { height?: number } }[] } };
        hit = body.data?.transactions?.[0] ?? null;
        if (hit?.hash) break;
        if (/^[0-9a-f]{64}$/i.test(id) && !id.startsWith("00")) hit = await midnightIndexed(id);
        if (hit?.hash) break;
      }
      if (!hit) await new Promise((resolve) => setTimeout(resolve, 3000));
    }
    if (!hit?.hash) {
      return receipt("midnight", kind, seat, digest, `Submitted but Preview did not index identifier ${candidates[0] || "empty"} yet. Last verified is ${VERIFIED_MIDNIGHT}.`, VERIFIED_MIDNIGHT, `https://midnight-preview.subscan.io/extrinsic/0x${VERIFIED_MIDNIGHT}`);
    }
    const listed = String(hit.hash);
    return receipt("midnight", kind, seat, digest, `Midnight Preview indexer lists this native tNIGHT anchor for ${label}. No Compact QVUSD. Not mainnet.`, listed, `https://midnight-preview.subscan.io/extrinsic/0x${listed}`);
  } catch (error) {
    const msg = error instanceof Error ? error.message.slice(0, 180) : "WASM load failed";
    return receipt("midnight", kind, seat, digest, `Midnight submit failed on this Vercel function (${msg}). Verified previous extrinsic remains ${VERIFIED_MIDNIGHT} at block 145619. No Compact QVUSD. Not mainnet.`, VERIFIED_MIDNIGHT, `https://midnight-preview.subscan.io/extrinsic/0x${VERIFIED_MIDNIGHT}`);
  }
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
