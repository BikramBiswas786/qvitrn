import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { gcm } from "@noble/ciphers/aes.js";
import { sha384 } from "@noble/hashes/sha2.js";
import { bytesToHex, randomBytes } from "@noble/hashes/utils.js";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { classifyWallets, connectionDecision } from "@/lib/midnight/connector.mjs";

const CELL = 6600;
const MAX_CELLS = 12;

type Found = {
  name?: string;
  apiVersion?: string;
  rdns?: string;
  connect: (networkId: string) => Promise<{
    getConnectionStatus?: () => Promise<{ status?: string; networkId?: string }>;
    getUnshieldedAddress?: () => Promise<unknown>;
  }>;
};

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

export function DataNftPage() {
  const [address, setAddress] = useState("");
  const [walletName, setWalletName] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState<"NFT" | "SFT">("NFT");
  const [supply, setSupply] = useState(2);
  const [busy, setBusy] = useState(false);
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
      const status = await api.getConnectionStatus?.();
      const decision = connectionDecision(status);
      if (!decision.ok) {
        setNote(decision.reason);
        return;
      }
      const owner = readAddress(await api.getUnshieldedAddress?.());
      if (!owner.startsWith("mn_addr_preview")) {
        setNote("The wallet did not return a Preview unshielded address. Nothing was minted.");
        return;
      }
      setAddress(owner);
      setWalletName(first.name || first.rdns || "Preview wallet");
      setNote(`${first.name || "Wallet"} connected. The mint will name this address as owner.`);
    } catch (cause) {
      setNote(cause instanceof Error ? cause.message : "The wallet did not connect.");
    } finally {
      setBusy(false);
    }
  }

  async function mint() {
    if (!address.startsWith("mn_addr_preview")) {
      setNote("Connect the wallet first. A mint without an owner address is refused.");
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
      const dek = randomBytes(32);
      const nonce = randomBytes(12);
      const ciphertext = gcm(dek, nonce).encrypt(plain);
      if (ciphertext.length > CELL * MAX_CELLS) {
        throw new Error(`Midnight Preview accepts at most ${MAX_CELLS} cells of ${CELL} ciphertext bytes (${CELL * MAX_CELLS} bytes). This file encrypts to ${ciphertext.length} bytes. It was not kept on the desk.`);
      }
      const count = Math.ceil(ciphertext.length / CELL);
      const chunks: string[] = [];
      for (let index = 0; index < count; index += 1) chunks.push(b64(ciphertext.subarray(index * CELL, index * CELL + CELL)));
      const objectId = bytesToHex(randomBytes(16));
      const commitment = bytesToHex(sha384(ciphertext));
      const supplyN = kind === "SFT" ? supply : 1;
      const canonical = `qv-data-nft@1\n${objectId}\n${address}\n${commitment}\n${ciphertext.length}\n${kind}\n${supplyN}`;
      const keys = ml_dsa65.keygen(randomBytes(32));
      const sig = ml_dsa65.sign(new TextEncoder().encode(canonical), keys.secretKey);
      setNote("Encrypted in this browser. Submitting ciphertext cells to Midnight Preview…");
      const sent = await fetch("/api/midnight/data-nft", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          op: "mint",
          owner: address,
          objectId,
          title: title || file.name,
          kind,
          supply: supplyN,
          commitment,
          pk: bytesToHex(keys.publicKey),
          sig: bytesToHex(sig),
          chunks,
        }),
      });
      const body = (await sent.json()) as Record<string, unknown>;
      if (!body.ok) {
        setNote(String(body.detail || "Midnight did not mint. Nothing incomplete was marked as done."));
        if (body.cells) setReceipt(body);
        return;
      }
      const keyFile = {
        schema: "qv-data-nft-key@1",
        objectId,
        alg: "AES-256-GCM",
        dek: bytesToHex(dek),
        nonce: bytesToHex(nonce),
        pq: "ML-DSA-65",
        publicKey: bytesToHex(keys.publicKey),
        secretKey: bytesToHex(keys.secretKey),
        note: "This file decrypts the ciphertext. It was not written on Midnight. Losing it means the ciphertext stays unreadable.",
      };
      const blob = new Blob([JSON.stringify(keyFile, null, 2)], { type: "application/json" });
      const href = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = href;
      anchor.download = `${objectId}.qkey.json`;
      anchor.click();
      URL.revokeObjectURL(href);
      setReceipt(body);
      setNote("Mint recorded. The key file downloaded in this browser. It is not on the chain. Only someone with that file can open the document.");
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
        Connect your Preview wallet and add a file. This browser encrypts it, then each chunk is written as Midnight Preview contract state. The desk does not keep the file. It keeps the transaction hashes. The key file stays on your machine.
      </p>
      <ul className="list-disc space-y-1 pl-5 text-sm text-mist">
        <li>A post-quantum signature proves the mint. It does not decrypt the file.</li>
        <li>Ciphertext on the chain can be copied. Copying it does not reveal the document while the key file stays off the chain.</li>
        <li>An AI that only reads the chain reads ciphertext, not the document. A stolen key file or a photo of the open document is outside what the chain can stop.</li>
        <li>The file bytes are the on-chain cells. A larger file than {MAX_CELLS} × {CELL} ciphertext bytes ({CELL * MAX_CELLS} bytes) is refused. It is not saved on the desk instead.</li>
      </ul>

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
        <button type="button" className="mt-4 min-h-11 rounded-md bg-[#e85d04] px-4 py-2 font-mono text-sm text-[#1a0d09] disabled:opacity-40" disabled={busy} onClick={() => void mint()}>
          {busy ? "Writing on Midnight…" : "Encrypt and mint on Midnight"}
        </button>
      </section>

      <p className="text-sm leading-relaxed text-foam" data-testid="data-nft-note">{note}</p>
      {receipt ? (
        <pre className="overflow-x-auto border border-line p-3 font-mono text-xs text-mist">{JSON.stringify(receipt, null, 2)}</pre>
      ) : null}
      <p className="text-sm text-mist">
        After a receipt, open the <Link className="text-[#ffb072] underline" to="/midnight/marketplace">marketplace</Link> and list it for 1, 2, or 3 tNIGHT. The file is encrypted here and is never opened by an image or document renderer.
      </p>
    </main>
  );
}
