import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { sha384 } from "@noble/hashes/sha2.js";
import { bytesToHex, randomBytes } from "@noble/hashes/utils.js";
import { classifyWallets, connectionDecision, explainConnectError } from "@/lib/midnight/connector.mjs";
import { generateDeskKeys, holdMessage, kemPublicFromHex, sealTo, signDesk } from "@/lib/midnight/dataset-seal.mjs";

const MAX_BYTES = 60_000;
const NATIVE = "0000000000000000000000000000000000000000000000000000000000000000";
const WALLET_KEYS = "qv-wallet-desk-v1";
const LAST_WALLET = "qv-wallet-last-v1";
const SESSION_KEY = "qv-desk-session-v1";

type Connected = {
  getConnectionStatus?: () => Promise<{ status?: string; networkId?: string }>;
  getUnshieldedAddress?: () => Promise<unknown>;
  makeTransfer?: (outputs: Array<{ kind: string; type: string; value: bigint; recipient: string }>, options?: { payFees?: boolean }) => Promise<{ tx?: string } | string>;
  submitTransaction?: (tx: string | { tx?: string }) => Promise<unknown>;
};

type Found = {
  name?: string;
  apiVersion?: string;
  rdns?: string;
  connect: (networkId: string) => Promise<Connected>;
};

type Desk = {
  name: string;
  deskId: string;
  dsaPk: string;
  dsaSk: string;
  kemPk: string;
  kemSk: string;
};

let session: { api: Connected; address: string } | null = null;

function bag() {
  return (window as unknown as { midnight?: Record<string, Found> }).midnight;
}

function readAddress(value: unknown) {
  if (typeof value === "string") return value;
  if (value && typeof value === "object" && "unshieldedAddress" in value) {
    const inner = (value as { unshieldedAddress?: unknown }).unshieldedAddress;
    if (typeof inner === "string") return inner;
  }
  return "";
}

function b64(bytes: Uint8Array) {
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text);
}

function txHash(submitted: unknown) {
  if (typeof submitted === "string") return submitted.replace(/^0x/i, "").toLowerCase();
  if (submitted && typeof submitted === "object") {
    const record = submitted as { txHash?: string; hash?: string; tx?: string };
    return String(record.txHash || record.hash || record.tx || "").replace(/^0x/i, "").toLowerCase();
  }
  return "";
}

function sensitiveHints(bytes: Uint8Array) {
  let text = "";
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return [] as string[];
  }
  const hits: string[] = [];
  if (/\b[2-9]\d{3}\s?\d{4}\s?\d{4}\b/.test(text)) hits.push("a 12-digit identity number");
  if (/\b[A-Z]{5}\d{4}[A-Z]\b/.test(text)) hits.push("a PAN-shaped token");
  if (/\b(?:account|a\/c|acct)[:\s#-]*\d{6,18}\b/i.test(text)) hits.push("an account number");
  return hits;
}

function documentText(name: string, bytes: Uint8Array, hints: string[]) {
  const sha = bytesToHex(sha384(bytes));
  let text = "";
  let binary = false;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    if (text.includes("\u0000")) binary = true;
  } catch {
    binary = true;
  }
  const head = `qv-owner-doc@1\nname: ${name}\nbytes: ${bytes.length}\nsha384: ${sha}\nsensitive: ${hints.join(", ") || "none"}\n`;
  if (!binary && text.length <= 50_000) return `${head}\n${text}`;
  return `${head}\nbinary: yes\npayload-b64: ${b64(bytes)}`;
}

function loadDesk(address: string): Desk | null {
  try {
    const raw = localStorage.getItem(WALLET_KEYS);
    const map = raw ? (JSON.parse(raw) as Record<string, Desk>) : {};
    const hit = map[address];
    if (!hit?.deskId?.startsWith("desk_") || !hit.kemSk || !hit.dsaSk) return null;
    return hit;
  } catch {
    return null;
  }
}

function saveDesk(address: string, desk: Desk) {
  const raw = localStorage.getItem(WALLET_KEYS);
  const map = raw ? (JSON.parse(raw) as Record<string, Desk>) : {};
  map[address] = desk;
  localStorage.setItem(WALLET_KEYS, JSON.stringify(map));
  localStorage.setItem(LAST_WALLET, address);
  sessionStorage.setItem(SESSION_KEY, JSON.stringify(desk));
}

export function DataNftPage() {
  const [address, setAddress] = useState("");
  const [walletName, setWalletName] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState<"NFT" | "SFT">("NFT");
  const [supply, setSupply] = useState(2);
  const [busy, setBusy] = useState(false);
  const [ack, setAck] = useState(false);
  const [hints, setHints] = useState<string[]>([]);
  const [note, setNote] = useState("Connect Lace or 1AM on Midnight Preview, then add a file.");
  const [receipt, setReceipt] = useState<Record<string, unknown> | null>(null);

  useEffect(() => {
    const found = classifyWallets(bag());
    if (found.compatible.length === 0) {
      setNote("No Lace or 1AM extension is injected. Install one on desktop Chrome or Edge, switch it to Midnight Preview, and press Connect. This page never asks for a recovery phrase.");
    }
  }, []);

  async function connect() {
    const found = classifyWallets(bag());
    const first = found.compatible[0] as Found | undefined;
    if (!first) {
      setNote("No compatible wallet. Install Lace or 1AM, switch the network to Midnight Preview, reload, and press Connect again.");
      return;
    }
    setBusy(true);
    try {
      const api = await first.connect("preview");
      const owner = readAddress(await api.getUnshieldedAddress?.());
      let status: { status?: string; networkId?: string } | undefined;
      try {
        status = await api.getConnectionStatus?.();
      } catch {
        status = undefined;
      }
      const decision = connectionDecision(status, owner);
      if (!decision.ok) {
        setNote(decision.reason);
        return;
      }
      if (!owner.startsWith("mn_addr_preview")) {
        setNote("The wallet did not return a Preview unshielded address. Nothing was minted.");
        return;
      }
      setAddress(owner);
      setWalletName(first.name || first.rdns || "Preview wallet");
      session = { api, address: owner };
      localStorage.setItem(LAST_WALLET, owner);
      setNote(decision.reason || `${first.name || "Wallet"} connected. This address pays 1 tNIGHT and holds the NFT.`);
    } catch (cause) {
      setNote(explainConnectError(cause));
    } finally {
      setBusy(false);
    }
  }

  async function mint() {
    if (!address.startsWith("mn_addr_preview") || !session || session.address !== address) {
      setNote("Connect the wallet first. A mint without an owner address is refused.");
      return;
    }
    if (typeof session.api.makeTransfer !== "function" || typeof session.api.submitTransaction !== "function") {
      setNote("This wallet cannot pay. Update Lace or 1AM, then connect again. Nothing was recorded.");
      return;
    }
    if (!file) {
      setNote("Add a file first.");
      return;
    }
    setBusy(true);
    setReceipt(null);
    try {
      const plain = new Uint8Array(await file.arrayBuffer());
      if (plain.length < 1) throw new Error("The file is empty.");
      if (plain.length > MAX_BYTES) throw new Error(`This mint seals up to ${MAX_BYTES} bytes. This file is ${plain.length} bytes. It was not sent.`);
      const found = sensitiveHints(plain);
      setHints(found);
      if (found.length > 0 && !ack) {
        setNote(`This file looks like it contains ${found.join(" and ")}. Nothing was uploaded and nothing was sent to an AI. Tick the box to seal it anyway.`);
        return;
      }
      const existing = loadDesk(address);
      const desk = existing || { name: walletName || "Preview", ...generateDeskKeys() };
      saveDesk(address, desk);
      const recipient = kemPublicFromHex(desk.kemPk);
      if (!recipient) throw new Error("The opening key on this device is not valid. Nothing was sent.");
      const objectId = bytesToHex(randomBytes(16));
      const doc = documentText(file.name, plain, found);
      const sealed = sealTo(doc, recipient, objectId);
      const supplyN = kind === "SFT" ? supply : 1;
      setNote("Sealed in this browser. Your wallet is paying 1 tNIGHT. That payment is the chain receipt.");
      const made = await session.api.makeTransfer(
        [{ kind: "native", type: NATIVE, value: 1n, recipient: address }],
        { payFees: true },
      );
      const txPayload = typeof made === "string" ? made : made?.tx;
      if (!txPayload) throw new Error("The wallet did not build a payment. Nothing was recorded.");
      const payTx = txHash(await session.api.submitTransaction(txPayload));
      if (!/^[0-9a-f]{64}$/.test(payTx)) throw new Error("The wallet did not return a payment hash. Nothing was recorded.");
      const message = holdMessage(objectId, address, desk.deskId, sealed.plaintextSha384, payTx);
      const sent = await fetch("/api/midnight/data-nft", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          op: "hold",
          owner: address,
          objectId,
          title: title || file.name,
          kind,
          supply: supplyN,
          deskId: desk.deskId,
          dsaPk: desk.dsaPk,
          sig: signDesk(message, desk.dsaSk),
          payTx,
          ...sealed,
        }),
      });
      const body = (await sent.json()) as Record<string, unknown>;
      if (!body.ok) {
        setNote(String(body.detail || "The hold was refused. The payment may still be on Preview. Nothing was marked held."));
        setReceipt(body);
        return;
      }
      setReceipt(body);
      setNote("Held. Open the marketplace Portfolio on this same browser to read it, download the sealed file, or list it. The opening key stays on this device.");
    } catch (cause) {
      setNote(cause instanceof Error ? cause.message : "The mint stopped.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-10 text-foam sm:px-8">
      <p className="font-mono text-xs tracking-[0.2em] text-copper uppercase">Person 1 · Midnight Preview · not mainnet</p>
      <h1 className="font-serif text-4xl leading-tight">Post-quantum encrypted Dataset NFTs</h1>
      <p className="text-base leading-relaxed text-foam">
        Connect a Preview wallet and add a file. This browser seals it to a key that stays on this device. Your wallet pays 1 tNIGHT. That payment is the chain receipt. The desk fee wallet is not used.
      </p>
      <ol className="list-decimal space-y-1 pl-5 text-sm text-mist">
        <li>Connect Lace or 1AM on Midnight Preview. The address is the owner.</li>
        <li>Add a file up to 60 KB. A local scan looks for identity-number shapes. The file is not sent to an AI and is not rendered as a document.</li>
        <li>Press seal. The wallet pays 1 tNIGHT to itself and submits that transaction. The hash is the receipt.</li>
        <li>Open the marketplace Portfolio on this same browser. Read it, download the sealed file, or list it for 1, 2, or 3 tNIGHT.</li>
        <li>A listing voids this device’s opening key. The buyer’s device gets a new key. The issuer address does not change.</li>
      </ol>

      <section className="border border-line p-4">
        <p className="font-mono text-[11px] tracking-widest text-copper uppercase">1. Wallet</p>
        <button type="button" className="mt-3 min-h-11 rounded-md bg-[#e85d04] px-4 py-2 font-mono text-sm text-[#1a0d09] disabled:opacity-40" disabled={busy} onClick={() => void connect()}>
          {busy ? "Working…" : "Connect Lace or 1AM"}
        </button>
        <p className="mt-2 break-all font-mono text-xs text-foam">{address ? `${walletName} · ${address}` : "No Preview address yet."}</p>
      </section>

      <section className="border border-line p-4">
        <p className="font-mono text-[11px] tracking-widest text-copper uppercase">2. File</p>
        <label className="mt-3 block text-sm text-mist">Title shown on the market</label>
        <input className="mt-1 w-full border border-line bg-[#0d1513] px-3 py-2 text-sm text-foam" value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Optional title" />
        <input className="mt-3 block text-sm text-foam" type="file" onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
        <div className="mt-3 flex flex-wrap gap-3 text-sm">
          <label className="flex items-center gap-2"><input type="radio" checked={kind === "NFT"} onChange={() => setKind("NFT")} /> NFT · supply 1</label>
          <label className="flex items-center gap-2"><input type="radio" checked={kind === "SFT"} onChange={() => setKind("SFT")} /> SFT · same ciphertext, recorded supply</label>
          {kind === "SFT" ? <input className="w-24 border border-line bg-[#0d1513] px-2 py-1 text-foam" type="number" min={2} value={supply} onChange={(event) => setSupply(Number(event.target.value) || 2)} /> : null}
        </div>
        {hints.length > 0 ? (
          <label className="mt-3 flex items-start gap-2 text-sm text-[#ffb072]">
            <input type="checkbox" checked={ack} onChange={(event) => setAck(event.target.checked)} />
            <span>This file matches {hints.join(" and ")}. Seal it anyway. The pattern check stayed in this browser.</span>
          </label>
        ) : null}
        <button type="button" className="mt-4 min-h-11 rounded-md bg-[#e85d04] px-4 py-2 font-mono text-sm text-[#1a0d09] disabled:opacity-40" disabled={busy} onClick={() => void mint()}>
          {busy ? "Waiting for the wallet…" : "Seal and pay 1 tNIGHT"}
        </button>
      </section>

      <p className="text-sm leading-relaxed text-foam" data-testid="data-nft-note">{note}</p>
      {receipt ? (
        <pre className="overflow-x-auto border border-line p-3 font-mono text-xs text-mist">{JSON.stringify(receipt, null, 2)}</pre>
      ) : null}
      <p className="text-sm text-mist">
        After the wallet returns a hash, open the <Link className="text-[#ffb072] underline" to="/midnight/marketplace">marketplace</Link> Portfolio on this browser. Read, download, or list from that card. Another wallet cannot open it.
      </p>
    </main>
  );
}
