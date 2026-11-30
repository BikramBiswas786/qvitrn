import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { bytesToHex } from "@noble/hashes/utils.js";
import { classifyWallets, connectionDecision, explainConnectError, within } from "@/lib/midnight/connector.mjs";
import { readRecentTxs } from "@/lib/midnight/preview-balance.mjs";
import { holdsFor, startReceiptTransfer, finishShieldedTransfer } from "@/lib/midnight/wallet-pay.mjs";
import {
  bindMessage,
  generateDeskKeys,
  kemPublicFromHex,
  kemSecretFromHex,
  acceptMessage,
  disputeMessage,
  openMessage,
  openSeal,
  ownerReport,
  possessMessage,
  releaseMessage,
  sealTo,
  signDesk,
} from "@/lib/midnight/dataset-seal.mjs";
import { buildQzip, desktopPassword, fileKeyCsv, fileKeyFor, fileNameFromReading, keyFromPaper, openingKeyCsv, originalFile, paperWords, readOpeningCsv, saveFileKey } from "@/lib/midnight/qzip.mjs";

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
  buyer_desk?: string | null;
  buyer_kem?: string | null;
  buyer_wallet?: string | null;
  pq_wrap?: {
    algorithm?: string;
    signatures?: string;
    ciphertextSha384?: string;
    kemPkSha384?: string;
    payTx?: string;
    mldsa?: string;
    slh?: string;
    verified?: boolean;
  } | null;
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

function mediaOf(name: string, bytes: Uint8Array) {
  const lower = name.toLowerCase();
  const head = bytes;
  if ((head[0] === 0xff && head[1] === 0xd8) || (head[0] === 0x89 && head[1] === 0x50) || (head[0] === 0x47 && head[1] === 0x49) || /\.(jpe?g|png|gif|webp|bmp|avif)$/i.test(lower)) {
    return { kind: "image" as const, mime: lower.endsWith(".png") ? "image/png" : lower.endsWith(".gif") ? "image/gif" : lower.endsWith(".webp") ? "image/webp" : "image/jpeg" };
  }
  if (/\.(mp4|webm|mov)$/i.test(lower) || (head[4] === 0x66 && head[5] === 0x74 && head[6] === 0x79 && head[7] === 0x70)) {
    return { kind: "video" as const, mime: lower.endsWith(".webm") ? "video/webm" : "video/mp4" };
  }
  if (/\.(mp3|wav|ogg|m4a)$/i.test(lower)) {
    return { kind: "audio" as const, mime: lower.endsWith(".wav") ? "audio/wav" : lower.endsWith(".ogg") ? "audio/ogg" : "audio/mpeg" };
  }
  return { kind: "file" as const, mime: "application/octet-stream" };
}

function visibleReading(reading: string) {
  return reading
    .split("\n")
    .filter((line) => !line.startsWith("payload-b64:") && !line.startsWith("payload:"))
    .join("\n");
}

function pastedSecret(raw: string) {
  const text = raw.trim();
  if (!text) return { error: "Choose the key CSV, or leave the box empty on the browser that sealed this file." };
  if (text.includes("opening-key")) {
    try {
      const secret = kemSecretFromHex(readOpeningCsv(text).kemSk);
      if (!secret) return { error: "The CSV opening-key line is not a full ML-KEM-768 key." };
      return { secret };
    } catch (cause) {
      return { error: cause instanceof Error ? cause.message : "That CSV could not be read." };
    }
  }
  const words = text.split(/\s+/);
  if (words.length === 32 && words.every((word) => /^[a-z]+$/i.test(word))) {
    try {
      const secret = kemSecretFromHex(keyFromPaper(text).kemSk);
      if (!secret) return { error: "Those 32 words did not make an opening key." };
      return { secret };
    } catch (cause) {
      return { error: cause instanceof Error ? cause.message : "Those words are not the paper phrase." };
    }
  }
  const hex = text.replace(/\s+/g, "");
  if (/^[0-9a-fA-F]{64}$/.test(hex)) {
    return { error: "That is desktop-password. It does not open this page. Choose the key CSV. The opening-key line is 4800 characters." };
  }
  if (!/^[0-9a-fA-F]+$/.test(hex) || hex.length % 2 !== 0) {
    return { error: "That is not the opening key. Choose the key CSV. Do not paste desktop-password or a piece of the key." };
  }
  if (hex.length !== 4800) {
    return { error: `This box has ${hex.length} hex characters. A spreadsheet cuts the key. Choose the key CSV. The opening-key line is 4800 characters.` };
  }
  const secret = kemSecretFromHex(hex);
  if (!secret) return { error: "That is not an ML-KEM-768 opening key." };
  return { secret };
}

function openFailure(cause: unknown, typed: string) {
  const message = cause instanceof Error ? cause.message : "";
  if (/aes-gcm|invalid tag|refused|decaps/i.test(message)) {
    const words = typed.trim().split(/\s+/);
    if (words.length === 32) return "Those 32 words are not the paper for this file. Each NFT has its own phrase. Words from another file do not open this one. Nothing is shown.";
    return "That key does not open this file. Choose this NFT's key CSV, or paste its own 32 words. Nothing is shown.";
  }
  return message || "The key did not open this NFT. Nothing is shown.";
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

const packedDownloads = new Map<string, { hash: string; fileName: string; bytes: Uint8Array; csv: string; safe: string }>();

function packDownload(item: Item, wrap: Wrap, desk: Desk, secretBytes?: Uint8Array) {
  const existing = packedDownloads.get(item.object_id);
  if (existing) return existing;
  const secret = secretBytes || kemSecretFromHex(desk.kemSk);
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
    password: secret,
  });
  const safe = fileName.replace(/[^\w.\-]+/g, "-").replace(/^\.+/, "").slice(0, 80) || "dataset";
  const owned = fileKeyFor(item.object_id);
  const kemSk = bytesToHex(secret);
  const row = {
    hash: packed.hash,
    fileName,
    bytes: packed.bytes,
    safe,
    csv: openingKeyCsv({ fileName, zipHash: packed.hash, deskId: desk.deskId, kemSk, desktopPassword: packed.desktopPassword || desktopPassword(secret), fileSha384: packed.fileSha384, passphrase: owned?.passphrase || "" }),
  };
  packedDownloads.set(item.object_id, row);
  return row;
}

function linkPair(item: Item, wrap: Wrap, desk: Desk, secretBytes?: Uint8Array) {
  const packed = packDownload(item, wrap, desk, secretBytes);
  return {
    zipUrl: URL.createObjectURL(new Blob([packed.bytes], { type: "application/zip" })),
    csvUrl: URL.createObjectURL(new Blob([packed.csv], { type: "text/csv;charset=utf-8" })),
    zipName: `${packed.safe}.zip`,
    csvName: `${packed.safe}-opening-key.csv`,
    zipSize: packed.bytes.length,
    csvSize: new TextEncoder().encode(packed.csv).length,
  };
}

export function MarketplacePage() {
  const [items, setItems] = useState<Item[]>([]);
  const [desk, setDesk] = useState<Desk | null>(null);
  const [wallet, setWallet] = useState("");
  const [note, setNote] = useState("Log in once. Attach a Preview wallet. Buy, open, download, or list from your portfolio.");
  const [busy, setBusy] = useState(false);
  const [readings, setReadings] = useState<Record<string, string>>({});
  const [lastPay, setLastPay] = useState<Record<string, string>>({});
  const [tab, setTab] = useState<"market" | "portfolio">("market");
  const [picked, setPicked] = useState("");
  const [history, setHistory] = useState<Array<{ hash: string; block: number | null }>>([]);
  const [historyNote, setHistoryNote] = useState("");
  const [paperKey, setPaperKey] = useState("");
  const [fileLinks, setFileLinks] = useState<Record<string, { zipUrl: string; csvUrl: string; zipName: string; csvName: string; zipSize: number; csvSize: number }>>({});
  const [cardNote, setCardNote] = useState<Record<string, string>>({});
  const [openedFile, setOpenedFile] = useState<Record<string, { name: string; url: string }>>({});

  async function load() {
    const sent = await fetch("/api/midnight/data-nft");
    const body = (await sent.json()) as { items?: Item[]; detail?: string; escrow_pk?: string };
    setItems(body.items ?? []);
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
    const owned = fileKeyFor(objectId);
    const secret = owned?.kemSk ? kemSecretFromHex(owned.kemSk) : desk ? kemSecretFromHex(desk.kemSk) : null;
    if (!secret) throw new Error("This browser has no opening key for this file. Restore its key CSV.");
    return openSeal(wrap, secret, objectId);
  }

  function reveal(objectId: string, wrap: Wrap) {
    const reading = decrypt(wrap, objectId);
    setReadings((current) => ({ ...current, [objectId]: ownerReport(reading) }));
    return reading;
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
      const made = await startReceiptTransfer(walletSession.api, wallet);
      const paid = await finishShieldedTransfer(walletSession.api, made);
      if (!paid.ok || !paid.txHash) {
        setNote(paid.detail || "The wallet did not submit the receipt transfer. Ownership was not moved.");
        return;
      }
      const payTx = paid.txHash;
      const from = item.holder || item.owner;
      const transfer = await fetch("/api/midnight/data-nft", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          op: "transfer",
          objectId: item.object_id,
          from,
          to: wallet,
          price: ask,
          payTx,
        }),
      });
      const moved = (await transfer.json()) as { ok?: boolean; detail?: string; tx?: string; url?: string };
      if (!moved.ok) {
        setNote(moved.detail || "The receipt is on Preview, but ownership did not move.");
        return;
      }
      setItems((current) => current.map((row) => row.object_id === item.object_id ? { ...row, holder: wallet, owner: wallet, price_tnight: null, possession: "held", manifest_tx: moved.tx || payTx, manifest_url: moved.url || `https://www.midnightexplorer.com/preview/tx/${moved.tx || payTx}` } : row));
      setLastPay((current) => ({ ...current, [item.object_id]: payTx }));
      setTab("portfolio");
      setNote(moved.detail || `Owned by ${short(wallet)}. Receipt ${payTx}.`);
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

  async function openHeld(item: Item, raw?: string) {
    const say = (text: string) => {
      setCardNote((current) => ({ ...current, [item.object_id]: text }));
      setNote(text);
    };
    if (!desk) {
      say("This browser has no desk for this address. Connect the wallet on this page, then press View again.");
      return;
    }
    const typed = String(raw ?? paperKey).trim();
    if (!typed) {
      say("Paste the 32 words from this file's paper, or choose its key CSV. An empty box does not open the file.");
      return;
    }
    const parsed = pastedSecret(typed);
    if (!parsed.secret) {
      say(parsed.error || "Choose the key CSV.");
      return;
    }
    const key = parsed.secret;
    const show = (wrap: Wrap) => {
      const reading = openSeal(wrap, key, item.object_id);
      const file = originalFile(reading);
      const text = new TextDecoder().decode(file.bytes);
      const shown = text.includes("\u0000")
        ? `Binary file ${file.name}, ${file.bytes.length} bytes. The key opened it. It is not shown as text.`
        : text;
      setReadings((current) => ({ ...current, [item.object_id]: shown }));
      const url = URL.createObjectURL(new Blob([file.bytes.slice()]));
      setOpenedFile((current) => ({ ...current, [item.object_id]: { name: file.name, url } }));
      say(`Opened with the key you gave. ${file.name} is on this card. ${file.bytes.length} bytes.`);
    };
    if (item.localWrap) {
      try {
        show(item.localWrap);
      } catch (cause) {
        say(openFailure(cause, typed));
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
          try {
            show(item.localWrap);
          } catch (cause) {
            say(openFailure(cause, typed));
          }
          return;
        }
        say(body.detail || "This browser does not have the sealed file. The server does not keep it. Restore is only on the computer that sealed it.");
        return;
      }
      show(body.wrap);
    } catch (cause) {
      say(openFailure(cause, typed));
    } finally {
      setBusy(false);
    }
  }

  async function prepareDownloads(item: Item) {
    const say = (text: string) => {
      setCardNote((current) => ({ ...current, [item.object_id]: text }));
      setNote(text);
    };
    if (!desk) {
      say("This browser has no desk for this address. Connect the wallet on this page, then press Prepare again.");
      return;
    }
    const owned = fileKeyFor(item.object_id);
    const stored = owned?.kemSk ? kemSecretFromHex(owned.kemSk) : kemSecretFromHex(desk.kemSk);
    if (!stored) {
      say("This browser has no opening key for this address. Connect the same wallet that sealed the NFT, then press Prepare again.");
      return;
    }
    const finish = (wrap: Wrap) => {
      const links = linkPair(item, wrap, desk, stored);
      setFileLinks((current) => ({ ...current, [item.object_id]: links }));
      say(`Two files are ready. ${links.zipName} is the document in a zip. ${links.csvName} has desktop-password for Windows and the 32 words for this page. Click both.`);
    };
    setBusy(true);
    try {
    if (item.localWrap) {
      try {
        finish(item.localWrap);
      } catch (cause) {
        say(cause instanceof Error ? cause.message : "Download failed.");
      }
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
        say(body.detail || "Could not fetch the sealed package.");
        return;
      }
      finish(body.wrap);
    } catch (cause) {
      const text = cause instanceof Error ? cause.message : "Download failed.";
      say(text);
    } finally {
      setBusy(false);
    }
  }

  async function trade(item: Item, price: 1 | 2 | 3) {
    const say = (text: string) => {
      setCardNote((current) => ({ ...current, [item.object_id]: text }));
      setNote(text);
    };
    if (!desk || !wallet) {
      say("Connect the wallet on this page, then list.");
      return;
    }
    setBusy(true);
    try {
      const sent = await fetch("/api/midnight/data-nft", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          op: "list",
          objectId: item.object_id,
          from: wallet,
          title: item.title,
          commitment: item.commitment || item.plaintext_sha384 || "",
          price,
        }),
      });
      const body = (await sent.json()) as { ok?: boolean; detail?: string; tx?: string; url?: string };
      if (!body.ok) {
        say(body.detail || "The listing did not send.");
        return;
      }
      setItems((current) => current.map((row) => row.object_id === item.object_id ? { ...row, price_tnight: price, possession: "listed" } : row));
      say(body.detail || `Listed for ${price} tNIGHT.${body.tx ? ` Cell ${body.tx}.` : ""}`);
      await load();
    } catch (cause) {
      say(cause instanceof Error ? cause.message : "The listing did not send.");
    } finally {
      setBusy(false);
    }
  }

  async function release(item: Item) {
    if (!desk || !item.buyer_desk) {
      setNote("There is no paid buyer for this seal.");
      return;
    }
    setBusy(true);
    try {
      const signed = { plaintextSha384: item.commitment || item.plaintext_sha384 || "" };
      const sig = signDesk(releaseMessage(item.object_id, desk.deskId, item.buyer_desk, signed), desk.dsaSk);
      const sent = await fetch("/api/midnight/data-nft", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ op: "release", objectId: item.object_id, deskId: desk.deskId, sig, plaintextSha384: signed.plaintextSha384 }),
      });
      const body = (await sent.json()) as { ok?: boolean; detail?: string };
      setNote(body.detail || (body.ok ? "Released. Give the buyer the zip. The server has no copy." : "The release did not send."));
      if (body.ok) await load();
    } catch (cause) {
      setNote(cause instanceof Error ? cause.message : "The release did not send.");
    } finally {
      setBusy(false);
    }
  }

  async function checkTrade(item: Item) {
    if (!desk) return;
    setBusy(true);
    try {
      const sig = signDesk(openMessage(item.object_id, desk.deskId), desk.dsaSk);
      const sent = await fetch("/api/midnight/data-nft", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ op: "offer", objectId: item.object_id, deskId: desk.deskId, sig }),
      });
      const body = (await sent.json()) as { ok?: boolean; detail?: string; plaintextSha384?: string };
      if (!body.ok || !body.plaintextSha384) {
        setNote(body.detail || "There is no release to check. The server has no file.");
        return;
      }
      const acceptSig = signDesk(acceptMessage(item.object_id, desk.deskId, body.plaintextSha384), desk.dsaSk);
      const done = await fetch("/api/midnight/data-nft", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ op: "accept", objectId: item.object_id, deskId: desk.deskId, sig: acceptSig }),
      });
      const result = (await done.json()) as { ok?: boolean; detail?: string };
      setNote(result.detail || "The check finished. Compare the zip the seller gave you with this hash.");
      await load();
    } catch (cause) {
      setNote(cause instanceof Error ? cause.message : "The check did not finish.");
    } finally {
      setBusy(false);
    }
  }

  const mineOf = (item: Item) => {
    if (!wallet) return false;
    if (item.holder) return item.holder === wallet || Boolean(item.localOnly && item.owner === wallet);
    return item.owner === wallet || Boolean(desk && (item.possessor === desk.deskId || item.buyer_wallet === wallet));
  };
  const holdRows = wallet ? (holdsFor(wallet) as Array<Record<string, string>>) : [];
  const holdById = new Map(holdRows.filter((row) => row?.objectId && row.kemCiphertextHex).map((row) => [row.objectId, row]));
  const wrapOf = (row: Record<string, string>) => ({
    kemCiphertextHex: row.kemCiphertextHex,
    aesNonceHex: row.aesNonceHex,
    aesCiphertextHex: row.aesCiphertextHex,
    plaintextSha384: row.plaintextSha384,
  });
  const localRows = holdRows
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
      manifest_url: row.payTx ? `https://www.midnightexplorer.com/preview/tx/${row.payTx}` : "",
      price_tnight: null,
      localWrap: wrapOf(row),
      localOnly: true,
    } as Item));
  const merged = [
    ...localRows,
    ...items.map((item) => {
      const row = holdById.get(item.object_id);
      return row ? { ...item, localWrap: wrapOf(row) } : item;
    }),
  ];
  const askPrice = (value: unknown) => {
    const price = Number(value);
    return price === 1 || price === 2 || price === 3 ? price : null;
  };
  const held = merged.filter(mineOf);
  const listed = merged.filter((item) => item.possession === "listed" || askPrice(item.price_tnight) !== null);
  const visible = tab === "portfolio" ? held : listed;

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-8 text-foam sm:px-6">
      <p className="font-mono text-xs tracking-[0.2em] text-copper uppercase">Person 1 · Midnight Preview · not mainnet</p>
      <h1 className="font-serif text-3xl leading-tight sm:text-4xl">Dataset market</h1>

      <section className="border border-line p-4 text-sm leading-relaxed">
        <h2 className="font-serif text-xl">How to use this page</h2>
        <ol className="mt-2 list-decimal space-y-1 pl-5">
          <li>Mint from the dataset page. Lace or 1AM signs a 1 tNIGHT send to yourself. That receipt shows in the wallet activity. The file is sealed in this browser with ML-KEM-768, AES-256-GCM, ML-DSA-65, and SLH-DSA. The opening key never leaves this device.</li>
          <li>Connect the same Preview wallet. Portfolio is this address on this page. Lace and 1AM do not have a gallery for these files. They show the tNIGHT receipt. The ciphertext is a Preview contract, not a picture inside the wallet.</li>
          <li>Buy a listing. The wallet signs the same 1 tNIGHT receipt. Ownership moves to your address and the NFT appears in Portfolio. The seller still has to give you the key CSV. The chain cannot open the file.</li>
          <li>Open Portfolio. Paste this file's 32 words, or choose its key CSV, then press View. An empty box does not open it.</li>
          <li>List a price from the card. That writes the listing, and the post-quantum ciphertext if this browser still has the seal, into a Preview contract. Another market can read that contract. It will not appear as an NFT image in Lace.</li>
        </ol>
        <p className="mt-3 text-mist">
          Midnight wallets do not show these sealed datasets inside the wallet app. The shielded receipt is not the file. Vercel stores ciphertext only. The server has no opening key.{" "}
          <Link className="text-[#ffb072] underline" to="/midnight/dataset-guide">Full guide, wallet to sealed file</Link>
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
          const ask = askPrice(item.price_tnight);
          const mine = mineOf(item);
          const listedItem = item.possession === "listed" || ask !== null || item.possessor === "escrow" || item.possession === "escrow";
          const issuer = item.issuer || item.owner;
          const reading = readings[item.object_id];
          const pay = lastPay[item.object_id] || item.pay_tx || "";
          const openCard = picked === item.object_id;
          return (
            <article key={item.object_id} className="border border-line p-4 text-sm">
              <button type="button" className="w-full text-left" onClick={() => setPicked(openCard ? "" : item.object_id)}>
                <h2 className="font-serif text-2xl">{item.title || "Dataset NFT"}</h2>
                <p className="mt-1 text-mist">{item.kind} · supply {item.supply} · {ask ? `${ask} tNIGHT` : "held"} · {item.pq_wrap?.signatures || item.pq_seal || "ML-KEM-768+AES-256-GCM"}</p>
                <p className="mt-2 break-all font-mono text-xs">{mine ? `Held by ${short(wallet)}` : listedItem ? "Listed · escrow" : `Held by ${short(item.holder || item.possessor || "other")}`}</p>
                {item.manifest_url ? <p className="mt-1 font-mono text-xs"><a className="text-[#ffb072] underline" href={item.manifest_url} target="_blank" rel="noreferrer">Preview ciphertext contract</a></p> : null}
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
                  {item.pq_wrap ? (
                    <div className="border border-line p-3 text-xs">
                      <p className="font-mono text-[11px] tracking-widest text-copper uppercase">PQ wrap on this receipt</p>
                      <p className="mt-2">Confidentiality: {item.pq_wrap.algorithm}. The document is sealed. The opening key is not on the chain.</p>
                      <p>Signatures: {item.pq_wrap.signatures}. They cover the document hash, the ciphertext hash, and this tx hash.</p>
                      <p>Verified: {item.pq_wrap.verified ? "yes" : "no"}.</p>
                      <p className="break-all font-mono">ML-DSA {item.pq_wrap.mldsa}</p>
                      <p className="break-all font-mono">SLH-DSA {item.pq_wrap.slh}</p>
                      <p className="break-all font-mono">Ciphertext SHA-384 {item.pq_wrap.ciphertextSha384}</p>
                      <p className="mt-2 text-mist">Midnight's own transfer is not a PQ transaction. The PQ is this wrap, bound to the receipt. Paste the opening key to read the document.</p>
                    </div>
                  ) : null}
                  {pay ? (
                    <a className="break-all text-[#ffb072] underline" href={`https://www.midnightexplorer.com/preview/tx/${pay}`} target="_blank" rel="noreferrer">
                      Payment {pay}
                    </a>
                  ) : null}
                  {reading ? <pre className="overflow-x-auto border border-line p-3 font-mono text-xs whitespace-pre-wrap">{visibleReading(reading)}</pre> : null}
                  {mine ? (
                    <>
                      <p className="text-xs text-mist">Paste the 32 words from this file's paper, or choose its key CSV. Words from another NFT do not open this one. An empty box does not open it.</p>
                      <label className="text-xs text-mist">
                        32 words, the key CSV text, or the opening-key line
                        <textarea className="mt-1 h-28 w-full border border-line bg-transparent p-2 font-mono text-xs" value={paperKey} onChange={(event) => setPaperKey(event.target.value)} placeholder="32 words from this file, in order" />
                      </label>
                      <label className="text-xs text-mist">
                        Choose the key CSV
                        <input className="mt-1 block text-xs" type="file" accept=".csv,text/csv" onChange={(event) => {
                          const picked = event.target.files?.[0];
                          if (!picked) return;
                          void picked.text().then((raw) => { setPaperKey(""); void openHeld(item, raw); });
                        }} />
                      </label>
                      <button type="button" className="min-h-11 w-full rounded-md border border-[#e85d04] px-3 py-2 font-mono text-xs text-[#ffb072] disabled:opacity-40" disabled={busy} onClick={() => void openHeld(item)}>
                        View this NFT
                      </button>
                      <button type="button" className="min-h-11 w-full rounded-md border border-line px-3 py-2 font-mono text-xs disabled:opacity-40" disabled={busy} onClick={() => void prepareDownloads(item)}>
                        Prepare both files
                      </button>
                      {cardNote[item.object_id] ? <p className="border border-[#e85d04] p-2 text-xs text-[#ffb072]">{cardNote[item.object_id]}</p> : null}
                      {openedFile[item.object_id] ? (
                        <a className="min-h-11 rounded-md border border-[#e85d04] px-3 py-2 text-center font-mono text-xs text-[#ffb072] underline" href={openedFile[item.object_id].url} download={openedFile[item.object_id].name}>
                          Save {openedFile[item.object_id].name} to this computer
                        </a>
                      ) : null}
                      {fileLinks[item.object_id] ? (
                        <>
                          <a className="min-h-11 rounded-md border border-line px-3 py-2 text-center font-mono text-xs text-[#ffb072] underline" href={fileLinks[item.object_id].zipUrl} download={fileLinks[item.object_id].zipName}>
                            Download 1 of 2 · {fileLinks[item.object_id].zipName} · {fileLinks[item.object_id].zipSize} bytes
                          </a>
                          <a className="min-h-11 rounded-md border border-line px-3 py-2 text-center font-mono text-xs text-[#ffb072] underline" href={fileLinks[item.object_id].csvUrl} download={fileLinks[item.object_id].csvName}>
                            Download 2 of 2 · {fileLinks[item.object_id].csvName} · {fileLinks[item.object_id].csvSize} bytes
                          </a>
                        </>
                      ) : null}
                      <p className="text-xs text-mist">Download 1 is a zip. Windows asks for a password. Type the desktop-password line from the CSV. The file inside is the document. The 32 words are not that password.</p>
                      <p className="text-xs text-mist">List a price. The seal stays on this browser. The server does not get a key.</p>
                      {item.buyer_kem && item.possession === "locked" && item.possessor === desk?.deskId ? (
                        <button type="button" className="min-h-11 w-full rounded-md bg-[#e85d04] px-3 py-2 font-mono text-xs text-[#1a0d09] disabled:opacity-40" disabled={busy} onClick={() => void release(item)}>
                          Deliver the seal. The receipt stays locked.
                        </button>
                      ) : null}
                      {item.possession === "delivered" && item.buyer_desk === desk?.deskId ? (
                        <button type="button" className="min-h-11 w-full rounded-md bg-[#e85d04] px-3 py-2 font-mono text-xs text-[#1a0d09] disabled:opacity-40" disabled={busy} onClick={() => void checkTrade(item)}>
                          Check the delivery
                        </button>
                      ) : null}
                      {([1, 2, 3] as const).map((price) => (
                        <button key={price} type="button" className="min-h-11 w-full rounded-md border border-[#e85d04] px-3 py-2 font-mono text-xs text-[#ffb072] disabled:opacity-40" disabled={busy} onClick={() => void trade(item, price)}>
                          List for {price} tNIGHT
                        </button>
                      ))}
                    </>
                  ) : listedItem && ask ? (
                    wallet ? (
                      <button type="button" className="min-h-11 w-full rounded-md bg-[#e85d04] px-3 py-2 font-mono text-xs text-[#1a0d09] disabled:opacity-40" disabled={busy} onClick={() => void buy(item)}>
                        Pay {ask} tNIGHT receipt and transfer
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
