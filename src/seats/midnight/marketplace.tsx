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
  note?: string;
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

function short(addr: string) {
  if (!addr || addr.length < 16) return addr;
  return `${addr.slice(0, 10)}…${addr.slice(-6)}`;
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

function downloadSeal(item: Item, wrap: Wrap, desk: Desk) {
  const blob = new Blob(
    [
      JSON.stringify(
        {
          schema: "qv-dataset-seal-package@1",
          objectId: item.object_id,
          title: item.title,
          issuer: item.issuer || item.owner,
          generation: item.generation || 1,
          pq: "ML-KEM-768+AES-256-GCM",
          plaintextSha384: wrap.plaintextSha384,
          wrap,
          note: "Open only with the desk secret key that received this wrap. The previous key cannot open it.",
          deskId: desk.deskId,
        },
        null,
        2,
      ),
    ],
    { type: "application/json" },
  );
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${item.title.replace(/\s+/g, "-").toLowerCase()}-${item.object_id.slice(0, 8)}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

export function MarketplacePage() {
  const [items, setItems] = useState<Item[]>([]);
  const [desk, setDesk] = useState<Desk | null>(null);
  const [name, setName] = useState("");
  const [wallet, setWallet] = useState("");
  const [escrowPk, setEscrowPk] = useState("");
  const [note, setNote] = useState("Log in once. Attach a Preview wallet. Buy, open, download, or list from your portfolio.");
  const [busy, setBusy] = useState(false);
  const [readings, setReadings] = useState<Record<string, string>>({});
  const [lastPay, setLastPay] = useState<Record<string, string>>({});
  const [tab, setTab] = useState<"market" | "portfolio">("market");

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
        setNote("Logged in. Attach a Midnight Preview wallet to pay with tNIGHT and see your profile.");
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
    setWallet("");
    walletSession = null;
    setNote("Logged out. Opening keys from this session are gone.");
  }

  async function connectWallet() {
    const found = classifyWallets((window as unknown as { midnight?: Record<string, Found> }).midnight);
    const first = found.compatible[0] as Found | undefined;
    if (!first) {
      setNote("No Lace or 1AM extension. Install one, switch to Midnight Preview, then attach. You can still open a held reading without paying.");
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
        setNote("The wallet did not return a Preview address. Switch the wallet to Midnight Preview and try again.");
        return;
      }
      walletSession = { api, address: owner };
      setWallet(owner);
      setNote("Wallet attached. Your profile is this address. Buys pay the listed tNIGHT on-chain, then rekey the seal to this desk.");
      setTab("portfolio");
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
      if (payTx) setLastPay((current) => ({ ...current, [item.object_id]: payTx }));
      setNote(payTx ? `Bought. Payment tx ${payTx}. The previous opening key is void. See your portfolio.` : `${body.detail} No wallet was attached, so no tNIGHT moved.`);
      setTab("portfolio");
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
      setNote("Opened in this browser. You can also download the sealed package and open it offline with this desk key.");
    } catch (cause) {
      setNote(cause instanceof Error ? cause.message : "The reading stayed sealed.");
    } finally {
      setBusy(false);
    }
  }

  async function downloadHeld(item: Item) {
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
        setNote(body.detail || "Could not fetch the sealed package.");
        return;
      }
      downloadSeal(item, body.wrap, desk);
      setNote("Downloaded the sealed package. Open it only with this desk’s ML-KEM secret key. The previous owner’s key cannot.");
    } catch (cause) {
      setNote(cause instanceof Error ? cause.message : "Download failed.");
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
      setNote(body.detail || "Listed. Your opening key no longer works.");
      await load();
    } catch (cause) {
      setNote(cause instanceof Error ? cause.message : "The listing did not send.");
    } finally {
      setBusy(false);
    }
  }

  const held = items.filter((item) => desk && item.possessor === desk.deskId);
  const listed = items.filter((item) => item.possessor === "escrow" || item.possession === "escrow");
  const visible = tab === "portfolio" ? held : listed;

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-8 text-foam sm:px-6">
      <p className="font-mono text-xs tracking-[0.2em] text-copper uppercase">Person 1 · Midnight Preview · not mainnet</p>
      <h1 className="font-serif text-3xl leading-tight sm:text-4xl">Dataset market</h1>

      <section className="border border-line p-4 text-sm leading-relaxed">
        <h2 className="font-serif text-xl">How to use this page</h2>
        <ol className="mt-2 list-decimal space-y-1 pl-5">
          <li>Log in once. That cuts an ML-KEM-768 + ML-DSA-65 desk key that stays in this browser.</li>
          <li>Attach a Midnight Preview wallet (Lace or 1AM). Your profile is that address.</li>
          <li>Buy a listing. The wallet pays the listed tNIGHT on-chain. The seal is rekeyed to your desk. The previous key cannot open it.</li>
          <li>Open for use, or download the sealed package and open it offline with your desk key.</li>
          <li>List it again from your portfolio for 1, 2, or 3 tNIGHT. Your key is voided until someone buys it back.</li>
        </ol>
        <p className="mt-3 text-mist">
          Midnight wallets do not natively display these contract-cell datasets. Your portfolio on this page is the holding view. Every owner record and payment is a real Preview transaction.{" "}
          <Link className="text-[#ffb072] underline" to="/midnight/guide">Full guide</Link>
        </p>
      </section>

      <section className="border border-line p-4">
        <h2 className="font-serif text-xl">Your profile</h2>
        {desk ? (
          <div className="mt-3 flex flex-col gap-3">
            <p className="text-sm">Logged in as {desk.name}. Opening key stays in this tab until you log out.</p>
            <p className="break-all font-mono text-xs text-mist">{desk.deskId}</p>
            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
              <button type="button" className="min-h-11 rounded-md border border-[#e85d04] px-3 py-2 font-mono text-xs text-[#ffb072] disabled:opacity-40" disabled={busy} onClick={() => void connectWallet()}>
                {wallet ? "Wallet attached" : "Attach Preview wallet"}
              </button>
              <button type="button" className="min-h-11 rounded-md border border-line px-3 py-2 font-mono text-xs disabled:opacity-40" disabled={busy} onClick={leave}>
                Log out
              </button>
            </div>
            {wallet ? (
              <div className="rounded-md border border-line p-3">
                <p className="font-mono text-xs text-copper">Profile · Preview address</p>
                <p className="mt-1 break-all font-mono text-xs">{wallet}</p>
                <a className="mt-1 inline-block text-xs text-[#ffb072] underline" href={`https://www.midnightexplorer.com/preview/address/${wallet}`} target="_blank" rel="noreferrer">
                  View on explorer
                </a>
                <p className="mt-2 text-xs text-mist">Holdings appear in the Portfolio tab. Buys from this address move tNIGHT and rekey the seal.</p>
              </div>
            ) : (
              <p className="text-sm text-mist">No wallet attached. You can open a held reading, but a buy will not move tNIGHT.</p>
            )}
          </div>
        ) : (
          <div className="mt-3 flex flex-col gap-3">
            <label className="text-sm" htmlFor="desk-name">Name on this desk</label>
            <input id="desk-name" className="min-h-11 border border-line bg-transparent px-3 py-2 text-base" value={name} maxLength={40} placeholder="Your name" onChange={(event) => setName(event.target.value)} />
            <button type="button" className="min-h-11 w-fit rounded-md bg-[#e85d04] px-4 py-2 font-mono text-sm text-[#1a0d09] disabled:opacity-40" disabled={busy} onClick={enter}>
              {busy ? "Working…" : "Log in to this page"}
            </button>
            <p className="text-sm text-mist">One login. Then attach a wallet and trade any listing.</p>
          </div>
        )}
      </section>

      <div className="flex gap-2 border-b border-line">
        <button type="button" className={`min-h-11 flex-1 border-b-2 font-mono text-sm ${tab === "market" ? "border-[#e85d04] text-[#ffb072]" : "border-transparent text-mist"}`} onClick={() => setTab("market")}>
          Market ({listed.length})
        </button>
        <button type="button" className={`min-h-11 flex-1 border-b-2 font-mono text-sm ${tab === "portfolio" ? "border-[#e85d04] text-[#ffb072]" : "border-transparent text-mist"}`} onClick={() => setTab("portfolio")}>
          Portfolio ({held.length})
        </button>
      </div>

      <p className="text-sm leading-relaxed" data-testid="market-note">{note}</p>

      <div className="flex flex-col gap-4">
        {visible.length === 0 ? (
          <p className="text-sm text-mist">
            {tab === "portfolio" ? "Nothing in this desk yet. Buy a listing from the Market tab." : "No listings right now."}
            {" "}
            <Link className="text-[#ffb072] underline" to="/midnight/data-nft">Mint one</Link>.
          </p>
        ) : null}
        {visible.map((item) => {
          const ask = item.price_tnight === 1 || item.price_tnight === 2 || item.price_tnight === 3 ? item.price_tnight : null;
          const mine = Boolean(desk && item.possessor === desk.deskId);
          const listedItem = item.possessor === "escrow" || item.possession === "escrow";
          const issuer = item.issuer || item.owner;
          const reading = readings[item.object_id];
          const pay = lastPay[item.object_id];
          return (
            <article key={item.object_id} className="border border-line p-4 text-sm">
              <h2 className="font-serif text-2xl">{item.title || "Dataset NFT"}</h2>
              <p className="mt-1 text-mist">{item.kind} · supply {item.supply} · {ask ? `${ask} tNIGHT` : "held"} · {item.pq_seal || "ML-KEM-768+AES-256-GCM"}</p>
              <p className="mt-2 break-all font-mono text-xs">Issuer {short(issuer)}</p>
              <p className="mt-1 break-all font-mono text-xs">{mine ? "Possession: your desk" : listedItem ? "Possession: escrow" : `Possession: ${short(item.possessor || "other")}`}</p>
              <p className="mt-1 break-all font-mono text-xs">Reading SHA-384 {item.plaintext_sha384 || item.commitment}</p>
              {item.note ? <p className="mt-1 text-xs text-mist">{item.note}</p> : null}
              <div className="mt-2 flex flex-col gap-1">
                {item.manifest_url ? (
                  <a className="text-[#ffb072] underline" href={item.manifest_url} target="_blank" rel="noreferrer">
                    Owner record {item.manifest_tx ? short(item.manifest_tx) : ""}
                  </a>
                ) : null}
                {pay ? (
                  <a className="text-[#ffb072] underline" href={`https://www.midnightexplorer.com/preview/tx/${pay}`} target="_blank" rel="noreferrer">
                    Your payment {short(pay)}
                  </a>
                ) : null}
              </div>
              {reading ? <pre className="mt-3 overflow-x-auto border border-line p-3 font-mono text-xs whitespace-pre-wrap">{reading}</pre> : null}
              {mine ? (
                <div className="mt-3 flex flex-col gap-2">
                  <button type="button" className="min-h-11 w-full rounded-md border border-[#e85d04] px-3 py-2 font-mono text-xs text-[#ffb072] disabled:opacity-40 sm:w-fit" disabled={busy} onClick={() => void openHeld(item)}>
                    Open for use
                  </button>
                  <button type="button" className="min-h-11 w-full rounded-md border border-line px-3 py-2 font-mono text-xs disabled:opacity-40 sm:w-fit" disabled={busy} onClick={() => void downloadHeld(item)}>
                    Download sealed package
                  </button>
                  <p className="text-xs text-mist">List for sale (your key is voided):</p>
                  <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
                    {([1, 2, 3] as const).map((price) => (
                      <button key={price} type="button" className="min-h-11 w-full rounded-md border border-[#e85d04] px-3 py-2 font-mono text-xs text-[#ffb072] disabled:opacity-40 sm:w-auto" disabled={busy} onClick={() => void trade(item, price)}>
                        List for {price} tNIGHT
                      </button>
                    ))}
                  </div>
                </div>
              ) : listedItem && ask ? (
                desk ? (
                  <button type="button" className="mt-3 min-h-11 w-full rounded-md bg-[#e85d04] px-3 py-2 font-mono text-xs text-[#1a0d09] disabled:opacity-40 sm:w-fit" disabled={busy} onClick={() => void buy(item)}>
                    Buy for use · {ask} tNIGHT
                  </button>
                ) : (
                  <p className="mt-3 text-xs text-mist">Log in above to buy this listing.</p>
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
