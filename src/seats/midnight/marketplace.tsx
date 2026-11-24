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
};

type Found = {
  name?: string;
  rdns?: string;
  connect: (networkId: string) => Promise<{
    getConnectionStatus?: () => Promise<{ status?: string; networkId?: string }>;
    getUnshieldedAddress?: () => Promise<unknown>;
  }>;
};

function readAddress(value: unknown) {
  if (typeof value === "string") return value;
  if (value && typeof value === "object" && "unshieldedAddress" in value) {
    const inner = (value as { unshieldedAddress?: unknown }).unshieldedAddress;
    if (typeof inner === "string") return inner;
  }
  return "";
}

export function MarketplacePage() {
  const [items, setItems] = useState<Item[]>([]);
  const [address, setAddress] = useState("");
  const [buyer, setBuyer] = useState("");
  const [note, setNote] = useState("Connect a Preview wallet to trade. The list is the public index. Ciphertext stays on Midnight.");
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
      setAddress(owner);
      setNote("Connected. A transfer writes a new Midnight cell naming the buyer. Hand them the key file separately. The chain does not move the key.");
    } catch (cause) {
      setNote(cause instanceof Error ? cause.message : "The wallet did not connect.");
    } finally {
      setBusy(false);
    }
  }

  async function transfer(objectId: string) {
    if (!address || !buyer.startsWith("mn_addr_preview")) {
      setNote("Connect your wallet and paste the buyer Preview address.");
      return;
    }
    setBusy(true);
    try {
      const sent = await fetch("/api/midnight/data-nft", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ op: "transfer", objectId, from: address, to: buyer.trim() }),
      });
      const body = (await sent.json()) as { ok?: boolean; detail?: string; url?: string };
      setNote(body.url ? `${body.detail} ${body.url}` : String(body.detail || "No receipt."));
      if (body.ok) await load();
    } catch (cause) {
      setNote(cause instanceof Error ? cause.message : "The transfer did not send.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-10 text-foam sm:px-8">
      <p className="font-mono text-xs tracking-[0.2em] text-copper uppercase">Person 1 · Midnight Preview · not mainnet</p>
      <h1 className="font-serif text-4xl leading-tight">Data NFT market</h1>
      <p className="text-base leading-relaxed">
        Connect the wallet that owns the mint. A trade writes the buyer’s Preview address into a new Midnight cell. The ciphertext does not move, and this page cannot open it. The seller gives the buyer the key file.
      </p>
      <button type="button" className="min-h-11 w-fit rounded-md bg-[#e85d04] px-4 py-2 font-mono text-sm text-[#1a0d09] disabled:opacity-40" disabled={busy} onClick={() => void connect()}>
        {busy ? "Working…" : "Connect Lace or 1AM"}
      </button>
      <p className="break-all font-mono text-xs">{address || "No wallet connected."}</p>
      <label className="text-sm text-mist">Buyer Preview address</label>
      <input className="border border-line bg-[#0d1513] px-3 py-2 font-mono text-xs text-foam" value={buyer} onChange={(event) => setBuyer(event.target.value)} placeholder="mn_addr_preview…" />
      <p className="text-sm leading-relaxed" data-testid="market-note">{note}</p>
      <div className="flex flex-col gap-3">
        {items.length === 0 ? <p className="text-sm text-mist">No mint is in the index yet. <Link className="text-[#ffb072] underline" to="/midnight/data-nft">Mint one</Link>.</p> : null}
        {items.map((item) => (
          <article key={item.object_id} className="border border-line p-4 text-sm">
            <h2 className="font-serif text-2xl">{item.title || "Data NFT"}</h2>
            <p className="mt-1 text-mist">{item.kind} · supply {item.supply} · {item.bytes} ciphertext bytes</p>
            <p className="mt-2 break-all font-mono text-xs">Owner {item.owner}</p>
            <p className="mt-1 break-all font-mono text-xs">SHA-384 {item.commitment}</p>
            {item.manifest_url ? <a className="mt-2 inline-block text-[#ffb072] underline" href={item.manifest_url} target="_blank" rel="noreferrer">Owner record</a> : null}
            <button type="button" className="mt-3 block min-h-11 rounded-md border border-[#e85d04] px-3 py-2 font-mono text-xs text-[#ffb072] disabled:opacity-40" disabled={busy || item.owner !== address} onClick={() => void transfer(item.object_id)}>
              {item.owner === address ? "Transfer to the buyer address" : "Connect the owner wallet to transfer"}
            </button>
          </article>
        ))}
      </div>
    </main>
  );
}
