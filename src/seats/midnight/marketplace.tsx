import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { classifyWallets, connectionDecision } from "@/lib/midnight/connector.mjs";

type Item = {
  object_id: string;
  owner: string;
  title: string;
  kind: string;
  supply: number;
  bytes: number;
  commitment: string;
  manifest_tx?: string;
  manifest_url?: string;
  price_tnight?: number | null;
};

type Connected = {
  getConnectionStatus?: () => Promise<{ status?: string; networkId?: string }>;
  getUnshieldedAddress?: () => Promise<unknown>;
  makeTransfer?: (outputs: Array<{ kind: string; type: string; value: bigint; recipient: string }>, options?: { payFees?: boolean }) => Promise<{ tx?: string } | string>;
  submitTransaction?: (tx: string | { tx?: string }) => Promise<unknown>;
};

type Found = {
  name?: string;
  rdns?: string;
  connect: (networkId: string) => Promise<Connected>;
};

const NATIVE = "0000000000000000000000000000000000000000000000000000000000000000";
let session: { api: Connected; address: string } | null = null;

function readAddress(value: unknown) {
  if (typeof value === "string") return value;
  if (value && typeof value === "object" && "unshieldedAddress" in value) {
    const inner = (value as { unshieldedAddress?: unknown }).unshieldedAddress;
    if (typeof inner === "string") return inner;
  }
  return "";
}

function txHash(submitted: unknown) {
  if (typeof submitted === "string") return submitted.replace(/^0x/i, "");
  if (submitted && typeof submitted === "object" && "txHash" in submitted) {
    return String((submitted as { txHash?: string }).txHash || "").replace(/^0x/i, "");
  }
  return "";
}

export function MarketplacePage() {
  const [items, setItems] = useState<Item[]>([]);
  const [address, setAddress] = useState("");
  const [note, setNote] = useState("Connect a Preview wallet. The owner lists a mint for 1, 2, or 3 tNIGHT. A buyer pays that amount from their own wallet.");
  const [busy, setBusy] = useState(false);

  async function load() {
    const sent = await fetch("/api/midnight/data-nft");
    const body = (await sent.json()) as { items?: Item[]; detail?: string };
    setItems(body.items ?? []);
    if (body.detail && !body.items?.length) setNote(body.detail);
  }

  useEffect(() => {
    void load();
  }, []);

  async function connect() {
    const found = classifyWallets((window as unknown as { midnight?: Record<string, Found> }).midnight);
    const first = found.compatible[0] as Found | undefined;
    if (!first) {
      setNote("No Lace or 1AM extension. Install one, switch it to Midnight Preview, and press Connect.");
      return;
    }
    setBusy(true);
    try {
      const api = await first.connect("preview");
      const decision = connectionDecision(await api.getConnectionStatus?.());
      if (!decision.ok) {
        setNote(decision.reason);
        return;
      }
      const owner = readAddress(await api.getUnshieldedAddress?.());
      if (!owner.startsWith("mn_addr_preview")) {
        setNote("The wallet did not return a Preview address.");
        return;
      }
      session = { api, address: owner };
      setAddress(owner);
      setNote("Connected. If this address owns a mint, pick 1, 2, or 3 tNIGHT to list it. A buyer pays that ask from their wallet.");
    } catch (cause) {
      setNote(cause instanceof Error ? cause.message : "The wallet did not connect.");
    } finally {
      setBusy(false);
    }
  }

  async function list(objectId: string, price: 1 | 2 | 3) {
    if (!address) {
      setNote("Connect the owner wallet before listing.");
      return;
    }
    setBusy(true);
    try {
      const sent = await fetch("/api/midnight/data-nft", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ op: "list", objectId, from: address, price }),
      });
      const body = (await sent.json()) as { ok?: boolean; detail?: string; url?: string };
      setNote(body.url ? `${body.detail} ${body.url}` : String(body.detail || "No receipt."));
      if (body.ok) await load();
    } catch (cause) {
      setNote(cause instanceof Error ? cause.message : "The listing did not send.");
    } finally {
      setBusy(false);
    }
  }

  async function buy(item: Item) {
    const price = item.price_tnight;
    if (!session || !address || price !== 1 && price !== 2 && price !== 3) {
      setNote("Connect a buyer wallet. The mint must already be listed for 1, 2, or 3 tNIGHT.");
      return;
    }
    if (item.owner === address) {
      setNote("The owner wallet cannot buy its own listing.");
      return;
    }
    if (typeof session.api.makeTransfer !== "function" || typeof session.api.submitTransaction !== "function") {
      setNote("This wallet cannot send tNIGHT. Update Lace or 1AM. Ownership was not changed.");
      return;
    }
    setBusy(true);
    try {
      const made = await session.api.makeTransfer(
        [{ kind: "unshielded", type: NATIVE, value: BigInt(price), recipient: item.owner }],
        { payFees: true },
      );
      const txPayload = typeof made === "string" ? made : made?.tx || "";
      if (!txPayload) {
        setNote("The wallet returned no payment. Ownership was not changed.");
        return;
      }
      const submitted = await session.api.submitTransaction(txPayload);
      const payTx = txHash(submitted);
      const sent = await fetch("/api/midnight/data-nft", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ op: "transfer", objectId: item.object_id, from: item.owner, to: address, price, payTx }),
      });
      const body = (await sent.json()) as { ok?: boolean; detail?: string; url?: string };
      setNote(body.url ? `${body.detail} ${body.url}` : String(body.detail || "No receipt."));
      if (body.ok) await load();
    } catch (cause) {
      setNote(cause instanceof Error ? `${cause.message} Ownership was not changed.` : "The wallet refused the payment. Ownership was not changed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-10 text-foam sm:px-8">
      <p className="font-mono text-xs tracking-[0.2em] text-copper uppercase">Person 1 · Midnight Preview · not mainnet</p>
      <h1 className="font-serif text-4xl leading-tight">Post-quantum encrypted Dataset NFTs</h1>
      <p className="text-base leading-relaxed">
        Connect the wallet that minted the dataset. List it for 1, 2, or 3 tNIGHT. A buyer connects their own wallet and pays that amount. The ciphertext stays encrypted. The seller still hands over the key file.
      </p>
      <button type="button" className="min-h-11 w-fit rounded-md bg-[#e85d04] px-4 py-2 font-mono text-sm text-[#1a0d09] disabled:opacity-40" disabled={busy} onClick={() => void connect()}>
        {busy ? "Working…" : "Connect Lace or 1AM"}
      </button>
      <p className="break-all font-mono text-xs">{address || "No wallet connected."}</p>
      <p className="text-sm leading-relaxed" data-testid="market-note">{note}</p>
      <div className="flex flex-col gap-3">
        {items.length === 0 ? <p className="text-sm text-mist">No mint is in the index yet. <Link className="text-[#ffb072] underline" to="/midnight/data-nft">Mint one</Link>.</p> : null}
        {items.map((item) => {
          const mine = item.owner === address;
          const ask = item.price_tnight === 1 || item.price_tnight === 2 || item.price_tnight === 3 ? item.price_tnight : null;
          return (
            <article key={item.object_id} className="border border-line p-4 text-sm">
              <h2 className="font-serif text-2xl">{item.title || "Dataset NFT"}</h2>
              <p className="mt-1 text-mist">{item.kind} · supply {item.supply} · {item.bytes ? `${item.bytes} ciphertext bytes · ` : ""}{ask ? `${ask} tNIGHT` : "not listed"}</p>
              <p className="mt-2 break-all font-mono text-xs">Owner {item.owner}</p>
              <p className="mt-1 break-all font-mono text-xs">SHA-384 {item.commitment}</p>
              {item.manifest_url ? <a className="mt-2 inline-block text-[#ffb072] underline" href={item.manifest_url} target="_blank" rel="noreferrer">Owner record</a> : null}
              {mine ? (
                <div className="mt-3 flex flex-wrap gap-2">
                  {([1, 2, 3] as const).map((price) => (
                    <button key={price} type="button" className="min-h-11 rounded-md border border-[#e85d04] px-3 py-2 font-mono text-xs text-[#ffb072] disabled:opacity-40" disabled={busy} onClick={() => void list(item.object_id, price)}>
                      List for {price} tNIGHT
                    </button>
                  ))}
                </div>
              ) : ask ? (
                <button type="button" className="mt-3 min-h-11 rounded-md bg-[#e85d04] px-3 py-2 font-mono text-xs text-[#1a0d09] disabled:opacity-40" disabled={busy || !address} onClick={() => void buy(item)}>
                  {address ? `Buy for ${ask} tNIGHT` : "Connect a wallet to buy"}
                </button>
              ) : (
                <p className="mt-3 text-xs text-mist">The owner has not listed a price.</p>
              )}
            </article>
          );
        })}
      </div>
    </main>
  );
}
