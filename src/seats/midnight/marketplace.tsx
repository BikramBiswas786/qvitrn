import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { classifyWallets, connectionDecision, explainConnectError, within } from "@/lib/midnight/connector.mjs";
import { readRecentTxs } from "@/lib/midnight/preview-balance.mjs";
import { payFromWallet, holdsFor } from "@/lib/midnight/wallet-pay.mjs";
import {
  bindMessage,
  generateDeskKeys,
  kemPublicFromHex,
  kemSecretFromHex,
  openMessage,
  openSeal,
  ownerReport,
  possessMessage,
  relistMessage,
  sealTo,
  signDesk,
} from "@/lib/midnight/dataset-seal.mjs";
import { buildQzip, fileNameFromReading, openingKeyCsv, openQuantumZip, originalFile, readOpeningCsv, readOpeningKey } from "@/lib/midnight/qzip.mjs";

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
  holder?: string | null;
  pay_tx?: string | null;
  localWrap?: Wrap;
  localOnly?: boolean;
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
const WALLET_KEYS = "qv-wallet-desk-v1";
const LAST_WALLET = "qv-wallet-last-v1";
let walletSession: { api: Connected; address: string } | null = null;

function readAddress(value: unknown) {
  if (typeof value === "string") return value;
  if (value && typeof value === "object" && "unshieldedAddress" in value) {
    const inner = (value as { unshieldedAddress?: unknown }).unshieldedAddress;
    if (typeof inner === "string") return inner;
  }
  return "";
}

function short(addr: string) {
  if (!addr || addr.length < 16) return addr;
  return `${addr.slice(0, 10)}…${addr.slice(-6)}`;
}

function visibleReading(reading: string) {
  return reading
    .split("\n")
    .filter((line) => !line.startsWith("payload-b64:") && !line.startsWith("payload:"))
    .join("\n");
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

function walletMap(): Record<string, Desk> {
  try {
    const raw = localStorage.getItem(WALLET_KEYS);
    const parsed = raw ? (JSON.parse(raw) as Record<string, Desk>) : {};
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function rememberedWallet() {
  try {
    const address = localStorage.getItem(LAST_WALLET) || "";
    return address.startsWith("mn_addr_preview") ? address : "";
  } catch {
    return "";
  }
}

function deskForWallet(address: string) {
  const hit = walletMap()[address];
  if (!hit?.deskId?.startsWith("desk_") || !hit.kemSk || !hit.dsaSk) return null;
  return hit;
}

function saveDeskForWallet(address: string, desk: Desk) {
  const map = walletMap();
  map[address] = desk;
  localStorage.setItem(WALLET_KEYS, JSON.stringify(map));
  sessionStorage.setItem(SESSION_KEY, JSON.stringify(desk));
}

function saveBlob(bytes: BlobPart, name: string, type: string) {
  const blob = new Blob([bytes], { type });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 2_000);
}

const packedDownloads = new Map<string, { hash: string; fileName: string; bytes: Uint8Array; csv: string; safe: string }>();

function packDownload(item: Item, wrap: Wrap, desk: Desk) {
  const existing = packedDownloads.get(item.object_id);
  if (existing) return existing;
  const secret = kemSecretFromHex(desk.kemSk);
  const publicKey = kemPublicFromHex(desk.kemPk);
  if (!secret || !publicKey) throw new Error("This device has no post-quantum opening key.");
  const reading = openSeal(wrap, secret, item.object_id);
  const file = originalFile(reading);
  const fileName = file.name || fileNameFromReading(reading) || item.title || "dataset";
  const packed = buildQzip({
    fileName,
    objectId: item.object_id,
    deskId: desk.deskId,
    plainBytes: file.bytes,
    publicKey,
  });
  const safe = fileName.replace(/[^\w.\-]+/g, "-").replace(/^\.+/, "").slice(0, 80) || "dataset";
  const row = {
    hash: packed.hash,
    fileName,
    bytes: packed.bytes,
    safe,
    csv: openingKeyCsv({ fileName, zipHash: packed.hash, deskId: desk.deskId, kemSk: desk.kemSk }),
  };
  packedDownloads.set(item.object_id, row);
  return row;
}

function downloadZip(item: Item, wrap: Wrap, desk: Desk) {
  const packed = packDownload(item, wrap, desk);
  saveBlob(packed.bytes, `${packed.safe}.zip`, "application/zip");
  return packed;
}

function downloadKey(item: Item, wrap: Wrap, desk: Desk) {
  const packed = packDownload(item, wrap, desk);
  saveBlob(packed.csv, `${packed.safe}-opening-key.csv`, "text/csv");
  return packed;
}

export function MarketplacePage() {
  const [items, setItems] = useState<Item[]>([]);
  const [desk, setDesk] = useState<Desk | null>(null);
  const [wallet, setWallet] = useState("");
  const [escrowPk, setEscrowPk] = useState("");
  const [note, setNote] = useState("Log in once. Attach a Preview wallet. Buy, open, download, or list from your portfolio.");
  const [busy, setBusy] = useState(false);
  const [readings, setReadings] = useState<Record<string, string>>({});
  const [lastPay, setLastPay] = useState<Record<string, string>>({});
  const [tab, setTab] = useState<"market" | "portfolio">("market");
  const [picked, setPicked] = useState("");
  const [history, setHistory] = useState<Array<{ hash: string; block: number | null }>>([]);
  const [historyNote, setHistoryNote] = useState("");
  const [importedKey, setImportedKey] = useState("");
  const [paperKey, setPaperKey] = useState("");

  async function load() {
    const sent = await fetch("/api/midnight/data-nft");
    const body = (await sent.json()) as { items?: Item[]; detail?: string; escrow_pk?: string };
    setItems(body.items ?? []);
    if (body.escrow_pk) setEscrowPk(body.escrow_pk);
    if (body.detail && !body.items?.length && !rememberedWallet()) setNote(body.detail);
  }

  useEffect(() => {
    const saved = rememberedWallet();
    const restored = (saved && deskForWallet(saved)) || loadDesk();
    if (restored) setDesk(restored);
    if (saved && restored) {
      setWallet(saved);
      setTab("portfolio");
      setNote(`Signed in on this device as ${short(saved)}. Read and download work. A payment needs the wallet to reach Preview again.`);
      void readRecentTxs(saved).then((recent) => {
        setHistory(recent.txs || []);
        setHistoryNote(recent.detail || "");
      });
    }
    void load();
  }, []);

  function leave() {
    sessionStorage.removeItem(SESSION_KEY);
    try {
      localStorage.removeItem(LAST_WALLET);
    } catch {
      /* the device blocked storage */
    }
    setDesk(null);
    setReadings({});
    setWallet("");
    walletSession = null;
    setNote("Logged out of this page. The opening key for that address stays on this device until you connect it again.");
  }

  async function connectWallet() {
    const found = classifyWallets((window as unknown as { midnight?: Record<string, Found> }).midnight);
    const first = found.compatible[0] as Found | undefined;
    if (!first) {
      setNote("No Lace or 1AM extension on Midnight Preview. On a phone, open this page inside the 1AM browser. On a computer, install the extension, switch it to Preview, and press Connect.");
      return;
    }
    setBusy(true);
    setNote("Waiting for Lace or 1AM. Approve the prompt in the wallet. This page stops after 20 seconds if the wallet does not answer.");
    try {
      const api = await within(
        first.connect("preview"),
        20_000,
        "Lace or 1AM did not answer. On a phone, open this page inside the 1AM browser and stay on PREV. On a computer, approve the extension popup. Nothing was stored.",
      );
      const owner = readAddress(
        await within(
          api.getUnshieldedAddress?.() ?? Promise.resolve(undefined),
          12_000,
          "The wallet opened but did not return an address. Switch it to Midnight Preview and press Connect again.",
        ),
      );
      let status: { status?: string; networkId?: string } | undefined;
      try {
        status = await within(api.getConnectionStatus?.() ?? Promise.resolve(undefined), 4_000, "status unread");
      } catch {
        status = undefined;
      }
      const decision = connectionDecision(status, owner);
      if (!decision.ok) {
        setNote(decision.reason);
        return;
      }
      if (!owner.startsWith("mn_addr_preview")) {
        setNote("The wallet did not return a Preview address. Switch it to Midnight Preview and connect again.");
        return;
      }
      const bound = deskForWallet(owner) || loadDesk() || { name: short(owner), ...generateDeskKeys() };
      saveDeskForWallet(owner, bound);
      try {
        localStorage.setItem(LAST_WALLET, owner);
      } catch {
        /* session still holds this tab */
      }
      walletSession = { api, address: owner };
      setDesk(bound);
      setWallet(owner);
      setTab("portfolio");
      setNote(decision.reason || "Connected. Portfolio and opening key are for this address on this device.");
      const sig = signDesk(bindMessage(bound.deskId, owner), bound.dsaSk);
      const sent = await fetch("/api/midnight/data-nft", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ op: "bind", deskId: bound.deskId, wallet: owner, dsaPk: bound.dsaPk, sig }),
      });
      const body = (await sent.json()) as { detail?: string };
      if (body.detail) setNote(body.detail);
      await load();
      const recent = await readRecentTxs(owner);
      setHistory(recent.txs || []);
      setHistoryNote(recent.detail || "");
    } catch (cause) {
      setNote(explainConnectError(cause));
    } finally {
      setBusy(false);
    }
  }

  function decrypt(wrap: Wrap, objectId: string) {
    if (!desk) throw new Error("This session has no opening key.");
    const secret = kemSecretFromHex(desk.kemSk);
    if (!secret) throw new Error("This session has no opening key.");
    return openSeal(wrap, secret, objectId);
  }

  function reveal(objectId: string, wrap: Wrap) {
    const reading = decrypt(wrap, objectId);
    setReadings((current) => ({ ...current, [objectId]: ownerReport(reading) }));
    return reading;
  }

  async function takeFile(file: File) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const asText = new TextDecoder().decode(bytes);
    if (file.name.endsWith(".csv") || asText.includes("opening-key,")) {
      try {
        const key = readOpeningCsv(asText);
        setImportedKey(key.kemSk);
        setPaperKey(key.kemSk);
        setNote("Key loaded from the CSV. Write it on paper, then delete the CSV. Choose the .qzip. The key was not sent anywhere.");
      } catch (cause) {
        setNote(cause instanceof Error ? cause.message : "That CSV was refused.");
      }
      return;
    }
    if (file.name.endsWith(".qkey") || asText.includes("\"qv-qzip-key@1\"")) {
      try {
        const key = readOpeningKey(asText);
        setImportedKey(key.kemSk);
        setPaperKey(key.kemSk);
        setNote("Opening key loaded on this device. Write it on paper if you have not already. Choose the .qzip.");
      } catch (cause) {
        setNote(cause instanceof Error ? cause.message : "That key file was refused.");
      }
      return;
    }
    await openPackage(file, bytes);
  }

  async function openPackage(file: File, already?: Uint8Array) {
    const kemSk = paperKey.trim() || importedKey || desk?.kemSk || "";
    if (!kemSk) {
      setNote("Load the opening key first. The zip does not contain it.");
      return;
    }
    setBusy(true);
    try {
      const bytes = already || new Uint8Array(await file.arrayBuffer());
      const secret = kemSecretFromHex(kemSk);
      if (!secret) throw new Error("This device has no ML-KEM-768 opening key.");
      if (bytes[0] === 0x51 || (bytes[0] === 0x50 && bytes[1] === 0x4b)) {
        const opened = openQuantumZip(bytes, secret);
        saveBlob(opened.bytes, opened.name, "application/octet-stream");
        setPicked(opened.objectId || "");
        setNote(`Opened the quantum zip. Saved ${opened.name}. This NFT has two files: the .qzip and the key CSV. The page does not show the document.`);
        return;
      }
      if (!desk) throw new Error("Connect the holding wallet before opening an older JSON package.");
      const parsed = JSON.parse(new TextDecoder().decode(bytes)) as { objectId?: string; wrap?: Wrap; document?: unknown };
      if (!parsed.wrap || !parsed.objectId) throw new Error("This is not a sealed dataset package.");
      if (parsed.document) throw new Error("This package includes a document field. It was refused.");
      const reading = decrypt(parsed.wrap, parsed.objectId);
      setReadings((current) => ({ ...current, [parsed.objectId as string]: ownerReport(reading) }));
      setPicked(parsed.objectId);
      setNote("The ML-KEM-768 secret on this device opened the older download. The document body is not shown and was not saved as a file.");
    } catch (cause) {
      setNote(cause instanceof Error ? cause.message : "The key on this device did not open that file.");
    } finally {
      setBusy(false);
    }
  }

  async function buy(item: Item) {
    if (!desk || !wallet || !walletSession) {
      setNote("Connect a Preview wallet first. A buy pays tNIGHT from that address, then the NFT shows in that wallet’s portfolio.");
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
      const issuer = item.issuer || item.owner;
      const paid = await payFromWallet(walletSession.api, {
        payer: wallet,
        recipient: issuer,
        whole: ask,
        listTxs: readRecentTxs,
        onStatus: setNote,
      });
      if (!paid.ok || !paid.payTx) {
        setNote(paid.detail || "The wallet did not submit the payment. Possession was not moved.");
        return;
      }
      const payTx = paid.payTx;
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
          wallet,
        }),
      });
      const body = (await sent.json()) as { ok?: boolean; detail?: string; wrap?: Wrap };
      if (!body.ok || !body.wrap) {
        setNote(body.detail || "Possession was not moved.");
        return;
      }
      reveal(item.object_id, body.wrap);
      setLastPay((current) => ({ ...current, [item.object_id]: payTx }));
      setPicked(item.object_id);
      setNote(`Bought by ${short(wallet)}. Payment ${payTx}. Open or download it from Portfolio.`);
      setTab("portfolio");
      await load();
      const recent = await readRecentTxs(wallet);
      setHistory(recent.txs || []);
      setHistoryNote(recent.detail || "");
    } catch (cause) {
      setNote(cause instanceof Error ? cause.message : "The buy did not finish.");
    } finally {
      setBusy(false);
    }
  }

  async function openHeld(item: Item) {
    if (!desk) return;
    if (item.localOnly && item.localWrap) {
      try {
        reveal(item.object_id, item.localWrap);
        setNote("Opened from this device. The file was not sent to an AI and is not rendered as a document.");
      } catch (cause) {
        setNote(cause instanceof Error ? cause.message : "The local seal did not open.");
      }
      return;
    }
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
        if (item.localWrap && item.possessor !== "escrow") {
          reveal(item.object_id, item.localWrap);
          setNote("Opened from this device. The desk index did not return a wrap.");
          return;
        }
        setNote(body.detail || "The reading stayed sealed.");
        return;
      }
      reveal(item.object_id, body.wrap);
      setNote("The key on this device opened the seal. The document body is not shown and was not saved as a file.");
    } catch (cause) {
      setNote(cause instanceof Error ? cause.message : "The reading stayed sealed.");
    } finally {
      setBusy(false);
    }
  }

  async function downloadHeld(item: Item, kind: "zip" | "csv") {
    if (!desk) return;
    const finish = (wrap: Wrap) => {
      const saved = kind === "zip" ? downloadZip(item, wrap, desk) : downloadKey(item, wrap, desk);
      setNote(kind === "zip"
        ? `Saved ${saved.fileName}.zip. Hash ${saved.hash}. This is the sealed zip. Use the other link for the key CSV.`
        : `Saved ${saved.fileName}-opening-key.csv. Write that key on paper, then delete the CSV. The other link is the zip.`);
    };
    setBusy(true);
    try {
      if (item.localOnly && item.localWrap) {
        finish(item.localWrap);
        return;
      }
      const sig = signDesk(openMessage(item.object_id, desk.deskId), desk.dsaSk);
      const sent = await fetch("/api/midnight/data-nft", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ op: "open", objectId: item.object_id, deskId: desk.deskId, sig }),
      });
      const body = (await sent.json()) as { ok?: boolean; detail?: string; wrap?: Wrap };
      if (!body.ok || !body.wrap) {
        if (item.localWrap && item.possessor !== "escrow") {
          finish(item.localWrap);
          return;
        }
        setNote(body.detail || "Could not fetch the sealed package.");
        return;
      }
      finish(body.wrap);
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
      let plain = "";
      if (item.localOnly && item.localWrap) {
        plain = decrypt(item.localWrap, item.object_id);
      } else {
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
        plain = decrypt(body.wrap, item.object_id);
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

  const mineOf = (item: Item) => Boolean(wallet && desk && (item.holder === wallet || item.possessor === desk.deskId || item.localOnly));
  const localRows = wallet
    ? (holdsFor(wallet) as Array<Record<string, string>>)
        .filter((row) => row?.objectId && row.kemCiphertextHex && !items.some((item) => item.object_id === row.objectId))
        .map((row) => ({
          object_id: row.objectId,
          owner: wallet,
          issuer: wallet,
          holder: wallet,
          possessor: row.deskId || desk?.deskId || "",
          title: row.title || "Dataset NFT",
          kind: "NFT",
          supply: 1,
          bytes: 0,
          commitment: row.plaintextSha384 || "",
          manifest_tx: row.payTx || "",
          manifest_url: row.payTx ? `https://preview.midnightexplorer.com/tx/${row.payTx}` : "",
          price_tnight: null,
          localWrap: {
            kemCiphertextHex: row.kemCiphertextHex,
            aesNonceHex: row.aesNonceHex,
            aesCiphertextHex: row.aesCiphertextHex,
            plaintextSha384: row.plaintextSha384,
          },
          localOnly: true,
        }))
    : [];
  const merged = [...localRows, ...items];
  const held = merged.filter(mineOf);
  const listed = merged.filter((item) => (item.possessor === "escrow" || item.possession === "escrow") && !mineOf(item));
  const visible = tab === "portfolio" ? held : listed;

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-8 text-foam sm:px-6">
      <p className="font-mono text-xs tracking-[0.2em] text-copper uppercase">Person 1 · Midnight Preview · not mainnet</p>
      <h1 className="font-serif text-3xl leading-tight sm:text-4xl">Dataset market</h1>

      <section className="border border-line p-4 text-sm leading-relaxed">
        <h2 className="font-serif text-xl">How to use this page</h2>
        <ol className="mt-2 list-decimal space-y-1 pl-5">
          <li>Mint from the dataset page. Your wallet pays 1 tNIGHT. The NFT then appears in Portfolio on this browser.</li>
          <li>Connect a Midnight Preview wallet. That address is the profile. The opening key is saved on this device for that address only.</li>
          <li>Buy a listing. The wallet pays the listed tNIGHT on-chain. The payment hash is stored with the NFT. The previous key cannot open it.</li>
          <li>Open Portfolio. One NFT has two download links. One saves the zip. The other saves the key CSV. Write the key on paper, then delete the CSV. Load the zip here with that key to save the original file.</li>
          <li>List it from that same card for 1, 2, or 3 tNIGHT. Your key stops working until you buy it back on this device.</li>
        </ol>
        <p className="mt-3 text-mist">
          Midnight wallets do not show these sealed datasets inside the wallet app. Portfolio on this page is the holding view. The payment hash is a Preview transaction. The reading opens only for the key on the holder’s device. Listing moves that key to escrow, and the buyer receives a new one.{" "}
          <Link className="text-[#ffb072] underline" to="/midnight/guide">Full guide</Link>
        </p>
      </section>

      <section className="border border-line p-4">
        <h2 className="font-serif text-xl">Wallet profile</h2>
        {wallet ? (
          <div className="mt-3 flex flex-col gap-3">
            <p className="font-mono text-xs text-copper">This portfolio is only for the connected address</p>
            <p className="break-all font-mono text-xs">{wallet}</p>
            <a className="text-xs text-[#ffb072] underline" href={`https://www.midnightexplorer.com/preview/address/${wallet}`} target="_blank" rel="noreferrer">
              Address on explorer
            </a>
            <p className="text-sm">Holdings: {held.length}. Tap a holding to read it, download the seal, or list it.</p>
            <div>
              <p className="font-mono text-xs text-copper">Recent Preview transactions</p>
              {history.length === 0 ? <p className="mt-1 text-xs text-mist">{historyNote || "No recent unshielded transactions listed yet."}</p> : (
                <ul className="mt-1 flex flex-col gap-1">
                  {history.map((tx) => (
                    <li key={tx.hash}>
                      <a className="break-all font-mono text-xs text-[#ffb072] underline" href={`https://www.midnightexplorer.com/preview/tx/${tx.hash}`} target="_blank" rel="noreferrer">
                        {tx.hash}{tx.block ? ` · block ${tx.block}` : ""}
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <button type="button" className="min-h-11 w-fit rounded-md border border-line px-3 py-2 font-mono text-xs disabled:opacity-40" disabled={busy} onClick={leave}>
              Disconnect this page
            </button>
            {walletSession ? null : (
              <button type="button" className="min-h-11 w-fit rounded-md bg-[#e85d04] px-4 py-2 font-mono text-sm text-[#1a0d09] disabled:opacity-40" disabled={busy} onClick={() => void connectWallet()}>
                {busy ? "Connecting…" : "Reconnect wallet for a payment"}
              </button>
            )}
          </div>
        ) : (
          <div className="mt-3 flex flex-col gap-3">
            <p className="text-sm">Connect Lace or 1AM on Midnight Preview. Portfolio, payment history, and the opening key follow that address on this device.</p>
            <button type="button" className="min-h-11 w-fit rounded-md bg-[#e85d04] px-4 py-2 font-mono text-sm text-[#1a0d09] disabled:opacity-40" disabled={busy} onClick={() => void connectWallet()}>
              {busy ? "Connecting…" : "Connect Preview wallet"}
            </button>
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
            {tab === "portfolio" ? (wallet ? "This address holds nothing yet. Buy from Market. After the payment confirms, the NFT appears here." : "Connect a Preview wallet. Portfolio lists only what that address bought.") : "No listings right now."}
            {" "}
            <Link className="text-[#ffb072] underline" to="/midnight/data-nft">Mint one</Link>.
          </p>
        ) : null}
        {visible.map((item) => {
          const ask = item.price_tnight === 1 || item.price_tnight === 2 || item.price_tnight === 3 ? item.price_tnight : null;
          const mine = mineOf(item);
          const listedItem = item.possessor === "escrow" || item.possession === "escrow";
          const issuer = item.issuer || item.owner;
          const reading = readings[item.object_id];
          const pay = lastPay[item.object_id] || item.pay_tx || "";
          const openCard = picked === item.object_id;
          return (
            <article key={item.object_id} className="border border-line p-4 text-sm">
              <button type="button" className="w-full text-left" onClick={() => setPicked(openCard ? "" : item.object_id)}>
                <h2 className="font-serif text-2xl">{item.title || "Dataset NFT"}</h2>
                <p className="mt-1 text-mist">{item.kind} · supply {item.supply} · {ask ? `${ask} tNIGHT` : "held"} · {item.pq_seal || "ML-KEM-768+AES-256-GCM"}</p>
                <p className="mt-2 break-all font-mono text-xs">{mine ? `Held by ${short(wallet)}` : listedItem ? "Listed · escrow" : `Held by ${short(item.holder || item.possessor || "other")}`}</p>
                <p className="mt-1 text-xs text-[#ffb072]">{mine ? (openCard ? "Close" : "Tap to read, download, or list") : listedItem ? (openCard ? "Close" : "Tap to buy") : ""}</p>
              </button>
              {openCard ? (
                <div className="mt-3 flex flex-col gap-2">
                  <p className="break-all font-mono text-xs">Issuer {short(issuer)}</p>
                  <p className="break-all font-mono text-xs">Reading SHA-384 {item.plaintext_sha384 || item.commitment}</p>
                  {item.manifest_url ? (
                    <a className="text-[#ffb072] underline" href={item.manifest_url} target="_blank" rel="noreferrer">
                      Owner record {item.manifest_tx ? short(item.manifest_tx) : ""}
                    </a>
                  ) : null}
                  {pay ? (
                    <a className="break-all text-[#ffb072] underline" href={`https://www.midnightexplorer.com/preview/tx/${pay}`} target="_blank" rel="noreferrer">
                      Payment {pay}
                    </a>
                  ) : null}
                  {reading ? <pre className="overflow-x-auto border border-line p-3 font-mono text-xs whitespace-pre-wrap">{visibleReading(reading)}</pre> : null}
                  {mine ? (
                    <>
                      <p className="text-xs text-mist">Two links. The zip is the sealed file. The CSV is the key. They are not the same download. Write the key on paper, then delete the CSV.</p>
                      <button type="button" className="min-h-11 w-full rounded-md border border-[#e85d04] px-3 py-2 font-mono text-xs text-[#ffb072] disabled:opacity-40" disabled={busy} onClick={() => void openHeld(item)}>
                        Open with this device key
                      </button>
                      <button type="button" className="min-h-11 w-full rounded-md border border-line px-3 py-2 font-mono text-xs disabled:opacity-40" disabled={busy} onClick={() => void downloadHeld(item, "zip")}>
                        Download zip
                      </button>
                      <button type="button" className="min-h-11 w-full rounded-md border border-line px-3 py-2 font-mono text-xs disabled:opacity-40" disabled={busy} onClick={() => void downloadHeld(item, "csv")}>
                        Download key CSV
                      </button>
                      <label className="text-xs text-mist">
                        Key from paper
                        <textarea className="mt-1 min-h-16 w-full border border-line bg-transparent p-2 font-mono text-xs" value={paperKey} onChange={(event) => setPaperKey(event.target.value.replace(/\s+/g, ""))} placeholder="Paste the opening key after you have copied it by hand" />
                      </label>
                      <label className="text-xs text-mist">
                        Open the zip with the key
                        <input className="mt-1 block w-full text-xs" type="file" accept=".qzip,.zip,.csv,.qkey,application/octet-stream,text/csv,application/json,.json" onChange={(event) => {
                          const pickedFile = event.target.files?.[0];
                          if (pickedFile) void takeFile(pickedFile);
                        }} />
                      </label>
                      <p className="text-xs text-mist">List for sale. Your key stops opening it.</p>
                      {([1, 2, 3] as const).map((price) => (
                        <button key={price} type="button" className="min-h-11 w-full rounded-md border border-[#e85d04] px-3 py-2 font-mono text-xs text-[#ffb072] disabled:opacity-40" disabled={busy} onClick={() => void trade(item, price)}>
                          List for {price} tNIGHT
                        </button>
                      ))}
                    </>
                  ) : listedItem && ask ? (
                    wallet ? (
                      <button type="button" className="min-h-11 w-full rounded-md bg-[#e85d04] px-3 py-2 font-mono text-xs text-[#1a0d09] disabled:opacity-40" disabled={busy} onClick={() => void buy(item)}>
                        Pay {ask} tNIGHT and take possession
                      </button>
                    ) : (
                      <button type="button" className="min-h-11 w-full rounded-md border border-[#e85d04] px-3 py-2 font-mono text-xs text-[#ffb072]" disabled={busy} onClick={() => void connectWallet()}>
                        Connect wallet to buy
                      </button>
                    )
                  ) : (
                    <p className="text-xs text-mist">Held by another wallet. The reading is not on this page.</p>
                  )}
                </div>
              ) : null}
            </article>
          );
        })}
      </div>
    </main>
  );
}
