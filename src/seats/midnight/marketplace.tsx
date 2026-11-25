import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { classifyWallets, connectionDecision } from "@/lib/midnight/connector.mjs";
import {
  generateDeskKeys,
  kemPublicFromHex,
  kemSecretFromHex,
  openMessage,
  openSeal,
  possessMessage,
  relistMessage,
  sealTo,
  signDesk,
} from "@/lib/midnight/dataset-seal.mjs";

type Item = {
  object_id: string;
  owner: string;
  issuer?: string;
  possessor?: string;
  possession?: string;
  title: string;
  kind: string;
  supply: number;
  bytes: number;
  commitment: string;
  manifest_tx?: string;
  manifest_url?: string;
  price_tnight?: number | null;
  plaintext_sha384?: string;
  generation?: number;
  pq_seal?: string;
};

type Desk = {
  name: string;
  deskId: string;
  dsaPk: string;
  dsaSk: string;
  kemPk: string;
  kemSk: string;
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

type Wrap = {
  kemCiphertextHex: string;
  aesNonceHex: string;
  aesCiphertextHex: string;
  plaintextSha384: string;
};

const SESSION_KEY = "qv-desk-session-v1";
const NATIVE = "0000000000000000000000000000000000000000000000000000000000000000";
let walletSession: { api: Connected; address: string } | null = null;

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

function loadDesk() {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Desk;
    if (!parsed.deskId?.startsWith("desk_") || !parsed.kemSk || !parsed.dsaSk) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function MarketplacePage() {
  const [items, setItems] = useState<Item[]>([]);
  const [desk, setDesk] = useState<Desk | null>(null);
  const [name, setName] = useState("");
  const [wallet, setWallet] = useState("");
  const [escrowPk, setEscrowPk] = useState("");
  const [note, setNote] = useState("Log in once. That session can buy or trade any listing on this page.");
  const [busy, setBusy] = useState(false);
  const [readings, setReadings] = useState<Record<string, string>>({});

  async function load() {
    const sent = await fetch("/api/midnight/data-nft");
    const body = (await sent.json()) as { items?: Item[]; detail?: string; escrow_pk?: string };
    setItems(body.items ?? []);
    if (body.escrow_pk) setEscrowPk(body.escrow_pk);
    if (body.detail && !body.items?.length) setNote(body.detail);
  }

  useEffect(() => {
    setDesk(loadDesk());
    void load();
  }, []);

  function enter() {
    setBusy(true);
    setNote("Cutting a post-quantum desk key in this browser…");
    window.setTimeout(() => {
      try {
        const keys = generateDeskKeys();
        const next = { name: name.trim().slice(0, 40) || "Desk", ...keys };
        sessionStorage.setItem(SESSION_KEY, JSON.stringify(next));
        setDesk(next);
        setNote("Logged in for this page. Buy or trade any listing without connecting again.");
      } catch (cause) {
        setNote(cause instanceof Error ? cause.message : "The desk key was not cut.");
      } finally {
        setBusy(false);
      }
    }, 40);
  }

  function leave() {
    sessionStorage.removeItem(SESSION_KEY);
    setDesk(null);
    setReadings({});
    setNote("Logged out of this page. Opening keys from this session are gone.");
  }

  async function connectWallet() {
    const found = classifyWallets((window as unknown as { midnight?: Record<string, Found> }).midnight);
    const first = found.compatible[0] as Found | undefined;
    if (!first) {
      setNote("No Lace or 1AM extension. You can still buy the sealed reading. tNIGHT is collected only when a wallet is attached once.");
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
      walletSession = { api, address: owner };
      setWallet(owner);
      setNote("Wallet attached once for this page. A buy pays the listed tNIGHT and then moves the sealed reading.");
    } catch (cause) {
      setNote(cause instanceof Error ? cause.message : "The wallet did not connect.");
    } finally {
      setBusy(false);
    }
  }

  function reveal(objectId: string, wrap: Wrap) {
    if (!desk) return "";
    const secret = kemSecretFromHex(desk.kemSk);
    if (!secret) throw new Error("This session has no opening key.");
    const reading = openSeal(wrap, secret, objectId);
    setReadings((current) => ({ ...current, [objectId]: reading }));
    return reading;
  }

  async function buy(item: Item) {
    if (!desk) {
      setNote("Log in once at the top. You do not connect on each dataset.");
      return;
    }
    const price = item.price_tnight;
    const ask = price === 1 || price === 2 || price === 3 ? price : null;
    if (!ask) {
      setNote("This dataset is not listed.");
      return;
    }
    setBusy(true);
    try {
      let payTx = "";
      const issuer = item.issuer || item.owner;
      if (walletSession && wallet) {
        if (typeof walletSession.api.makeTransfer !== "function" || typeof walletSession.api.submitTransaction !== "function") {
          setNote("This wallet cannot send tNIGHT. The reading was not moved.");
          return;
        }
        const made = await walletSession.api.makeTransfer(
          [{ kind: "unshielded", type: NATIVE, value: BigInt(ask), recipient: issuer }],
          { payFees: true },
        );
        const txPayload = typeof made === "string" ? made : made?.tx || "";
        if (!txPayload) {
          setNote("The wallet returned no payment. The reading was not moved.");
          return;
        }
        payTx = txHash(await walletSession.api.submitTransaction(txPayload));
      }
      const sig = signDesk(possessMessage(item.object_id, desk.deskId, desk.kemPk), desk.dsaSk);
      const sent = await fetch("/api/midnight/data-nft", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          op: "possess",
          objectId: item.object_id,
          deskId: desk.deskId,
          kemPk: desk.kemPk,
          dsaPk: desk.dsaPk,
          sig,
          payTx,
        }),
      });
      const body = (await sent.json()) as { ok?: boolean; detail?: string; wrap?: Wrap };
      if (!body.ok || !body.wrap) {
        setNote(body.detail || "Possession was not moved.");
        return;
      }
      reveal(item.object_id, body.wrap);
      setNote(payTx ? `${body.detail} Payment ${payTx}.` : `${body.detail} No wallet was attached, so no tNIGHT moved.`);
      await load();
    } catch (cause) {
      setNote(cause instanceof Error ? cause.message : "The buy did not finish.");
    } finally {
      setBusy(false);
    }
  }

  async function openHeld(item: Item) {
    if (!desk) return;
    setBusy(true);
    try {
      const sig = signDesk(openMessage(item.object_id, desk.deskId), desk.dsaSk);
      const sent = await fetch("/api/midnight/data-nft", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ op: "open", objectId: item.object_id, deskId: desk.deskId, sig }),
      });
      const body = (await sent.json()) as { ok?: boolean; detail?: string; wrap?: Wrap };
      if (!body.ok || !body.wrap) {
        setNote(body.detail || "The reading stayed sealed.");
        return;
      }
      reveal(item.object_id, body.wrap);
      setNote("Opened in this browser. An agent reading the market index does not get this text.");
    } catch (cause) {
      setNote(cause instanceof Error ? cause.message : "The reading stayed sealed.");
    } finally {
      setBusy(false);
    }
  }

  async function trade(item: Item, price: 1 | 2 | 3) {
    if (!desk) return;
    setBusy(true);
    try {
      let plain = readings[item.object_id];
      if (!plain) {
        const sig = signDesk(openMessage(item.object_id, desk.deskId), desk.dsaSk);
        const sent = await fetch("/api/midnight/data-nft", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ op: "open", objectId: item.object_id, deskId: desk.deskId, sig }),
        });
        const body = (await sent.json()) as { ok?: boolean; detail?: string; wrap?: Wrap };
        if (!body.ok || !body.wrap) {
          setNote(body.detail || "The reading could not be returned to escrow.");
          return;
        }
        plain = reveal(item.object_id, body.wrap);
      }
      const pk = kemPublicFromHex(escrowPk);
      if (!pk || !plain) {
        setNote("Escrow has no public key yet. Refresh the page.");
        return;
      }
      const sealed = sealTo(plain, pk, item.object_id);
      const sig = signDesk(relistMessage(item.object_id, desk.deskId, price, sealed), desk.dsaSk);
      const sent = await fetch("/api/midnight/data-nft", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          op: "relist",
          objectId: item.object_id,
          deskId: desk.deskId,
          price,
          sig,
          ...sealed,
        }),
      });
      const body = (await sent.json()) as { ok?: boolean; detail?: string };
      if (!body.ok) {
        setNote(body.detail || "The listing did not send.");
        return;
      }
      setReadings((current) => {
        const next = { ...current };
        delete next[item.object_id];
        return next;
      });
      setNote(body.detail || "Listed.");
      await load();
    } catch (cause) {
      setNote(cause instanceof Error ? cause.message : "The listing did not send.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-10 text-foam sm:px-8">
      <p className="font-mono text-xs tracking-[0.2em] text-copper uppercase">Person 1 · Midnight Preview · not mainnet</p>
      <h1 className="font-serif text-4xl leading-tight">Post-quantum encrypted Dataset NFTs</h1>
      <p className="text-base leading-relaxed">
        Log in once on this page, then buy or trade any listing. The minting authority stays the issuer. What moves is possession of the sealed reading: a new ML-KEM-768 key, then AES-256-GCM. The previous key stops opening it.
      </p>

      <section className="border border-line p-4">
        <h2 className="font-serif text-2xl">This page</h2>
        {desk ? (
          <div className="mt-3 flex flex-col gap-3">
            <p className="text-sm">Logged in as {desk.name}. This session covers every dataset below. The opening key stays in this browser until you log out or close the tab.</p>
            <p className="break-all font-mono text-xs">{desk.deskId}</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="min-h-11 rounded-md border border-[#e85d04] px-3 py-2 font-mono text-xs text-[#ffb072] disabled:opacity-40" disabled={busy} onClick={() => void connectWallet()}>
                {wallet ? "Wallet attached" : "Attach wallet once"}
              </button>
              <button type="button" className="min-h-11 rounded-md border border-line px-3 py-2 font-mono text-xs disabled:opacity-40" disabled={busy} onClick={leave}>
                Log out
              </button>
            </div>
            <p className="break-all font-mono text-xs">{wallet || "No wallet. Buys still move the sealed reading. tNIGHT is collected only if you attach a wallet."}</p>
          </div>
        ) : (
          <div className="mt-3 flex flex-col gap-3">
            <label className="text-sm" htmlFor="desk-name">Name on this desk</label>
            <input id="desk-name" className="min-h-11 border border-line bg-transparent px-3 py-2 text-base" value={name} maxLength={40} placeholder="Your name" onChange={(event) => setName(event.target.value)} />
            <button type="button" className="min-h-11 w-fit rounded-md bg-[#e85d04] px-4 py-2 font-mono text-sm text-[#1a0d09] disabled:opacity-40" disabled={busy} onClick={enter}>
              {busy ? "Working…" : "Log in to this page"}
            </button>
            <p className="text-sm text-mist">One login. No connect button on each NFT.</p>
          </div>
        )}
      </section>

      <section className="border border-line p-4 text-sm leading-relaxed">
        <h2 className="font-serif text-2xl">Hidden from an agent that only browses</h2>
        <p className="mt-2">
          The public index returns the title, the issuer, the price, and a SHA-384 of the reading. It does not return the reading. While a dataset is listed, the opening key sits in desk escrow. After a buy, escrow is deleted and a new key is sealed to the buyer’s browser. The secret key never goes to the server.
        </p>
        <p className="mt-2">
          Pretzel, the a16z lattice signature in eprint 2026/2970, is smaller than ML-DSA and its proof uses fewer assumptions. It does not encrypt, and there is no reviewed browser implementation, so this desk still signs with ML-DSA-65. The dataset seal is ML-KEM-768 plus AES-256-GCM.
        </p>
      </section>

      <p className="text-sm leading-relaxed" data-testid="market-note">{note}</p>
      <div className="flex flex-col gap-3">
        {items.length === 0 ? <p className="text-sm text-mist">No mint is in the index yet. <Link className="text-[#ffb072] underline" to="/midnight/data-nft">Mint one</Link>.</p> : null}
        {items.map((item) => {
          const ask = item.price_tnight === 1 || item.price_tnight === 2 || item.price_tnight === 3 ? item.price_tnight : null;
          const mine = Boolean(desk && item.possessor === desk.deskId);
          const listed = item.possessor === "escrow" || item.possession === "escrow";
          const issuer = item.issuer || item.owner;
          const reading = readings[item.object_id];
          return (
            <article key={item.object_id} className="border border-line p-4 text-sm">
              <h2 className="font-serif text-2xl">{item.title || "Dataset NFT"}</h2>
              <p className="mt-1 text-mist">{item.kind} · supply {item.supply} · {ask ? `${ask} tNIGHT` : "held, not listed"} · {item.pq_seal || "ML-KEM-768+AES-256-GCM"}</p>
              <p className="mt-2 break-all font-mono text-xs">Issuer {issuer}</p>
              <p className="mt-1 break-all font-mono text-xs">{mine ? "Possession: this desk" : listed ? "Possession: escrow" : `Possession: ${item.possessor || "unsealed"}`}</p>
              <p className="mt-1 break-all font-mono text-xs">Reading SHA-384 {item.plaintext_sha384 || item.commitment}</p>
              {item.manifest_url ? <a className="mt-2 inline-block text-[#ffb072] underline" href={item.manifest_url} target="_blank" rel="noreferrer">Owner record</a> : null}
              {reading ? <pre className="mt-3 overflow-x-auto border border-line p-3 font-mono text-xs whitespace-pre-wrap">{reading}</pre> : null}
              {mine ? (
                <div className="mt-3 flex flex-col gap-2">
                  <button type="button" className="min-h-11 w-fit rounded-md border border-[#e85d04] px-3 py-2 font-mono text-xs text-[#ffb072] disabled:opacity-40" disabled={busy} onClick={() => void openHeld(item)}>
                    Open for use
                  </button>
                  <div className="flex flex-wrap gap-2">
                    {([1, 2, 3] as const).map((price) => (
                      <button key={price} type="button" className="min-h-11 rounded-md border border-[#e85d04] px-3 py-2 font-mono text-xs text-[#ffb072] disabled:opacity-40" disabled={busy} onClick={() => void trade(item, price)}>
                        Trade for {price} tNIGHT
                      </button>
                    ))}
                  </div>
                </div>
              ) : listed && ask ? (
                desk ? (
                  <button type="button" className="mt-3 min-h-11 rounded-md bg-[#e85d04] px-3 py-2 font-mono text-xs text-[#1a0d09] disabled:opacity-40" disabled={busy} onClick={() => void buy(item)}>
                    Buy for use · {ask} tNIGHT
                  </button>
                ) : (
                  <p className="mt-3 text-xs text-mist">Log in above to buy this, or any other listing, with the same session.</p>
                )
              ) : (
                <p className="mt-3 text-xs text-mist">Held by another desk. The reading is not on this page.</p>
              )}
            </article>
          );
        })}
      </div>
    </main>
  );
}
