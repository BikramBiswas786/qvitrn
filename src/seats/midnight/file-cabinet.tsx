import { useEffect, useState } from "react";
import { generateVaultKeys, openVault, packSha384, sealVault, vaultMode, fingerprintManifest } from "@/lib/qvitrn/vault-core.mjs";
import { sealOnMidnight } from "@/lib/midnight/desk-client";

const SLOT = "qv-midnight-vault@1";
const DB_NAME = "qv-midnight-vault";
const DB_STORE = "packs";

type Keys = {
  kemPublicKey: string;
  kemSecretKey: string;
  dsaPublicKey: string;
  dsaSecretKey: string;
  xPublicKey?: string;
  xSecretKey?: string;
  slhPublicKey?: string;
  slhSecretKey?: string;
};

type Pack = Record<string, unknown> & { name?: string; plainBytes?: number };

type Item = {
  id: string;
  name: string;
  plainBytes: number;
  isManifest: boolean;
  packSha?: string;
  cid?: string;
  tx?: string;
  url?: string;
  statement?: string;
};

type Stored = {
  keys?: Keys;
  items?: Item[];
  packs?: Pack[];
  ack?: boolean;
  lastTx?: string;
  lastUrl?: string;
  lastStatement?: string;
};

function readStored(): Stored {
  try {
    const parsed = JSON.parse(localStorage.getItem(SLOT) || "{}") as Stored;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeStored(next: Stored) {
  const copy: Stored = { ...next };
  delete copy.packs;
  localStorage.setItem(SLOT, JSON.stringify(copy));
}

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  URL.revokeObjectURL(url);
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(DB_STORE)) request.result.createObjectStore(DB_STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function putPack(id: string, pack: Pack) {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(DB_STORE, "readwrite");
    tx.objectStore(DB_STORE).put(pack, id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

async function getPack(id: string): Promise<Pack | null> {
  const db = await openDb();
  const pack = await new Promise<Pack | null>((resolve, reject) => {
    const tx = db.transaction(DB_STORE, "readonly");
    const request = tx.objectStore(DB_STORE).get(id);
    request.onsuccess = () => resolve((request.result as Pack) || null);
    request.onerror = () => reject(request.error);
  });
  db.close();
  return pack;
}

function newId() {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function MidnightFileCabinet() {
  const [keys, setKeys] = useState<Keys | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [ack, setAck] = useState(false);
  const [pending, setPending] = useState<File | null>(null);
  const [note, setNote] = useState("Cut a vault key and save vault-keys.json before sealing a file.");
  const [busy, setBusy] = useState("");
  const [last, setLast] = useState<{ tx?: string; url?: string; statement?: string }>({});

  useEffect(() => {
    const saved = readStored();
    setKeys(saved.keys ?? null);
    setAck(Boolean(saved.ack && saved.keys));
    setLast({ tx: saved.lastTx, url: saved.lastUrl, statement: saved.lastStatement });
    const existing = saved.items ?? [];
    if (saved.packs?.length) {
      void (async () => {
        const migrated: Item[] = [...existing];
        for (const pack of saved.packs || []) {
          const id = newId();
          try {
            await putPack(id, pack);
            migrated.unshift({
              id,
              name: String(pack.name || "file"),
              plainBytes: Number(pack.plainBytes || 0),
              isManifest: Boolean((pack as { isManifest?: boolean }).isManifest),
            });
          } catch {
            /* leave the old copy if this browser refuses IndexedDB */
          }
        }
        writeStored({ ...saved, items: migrated.slice(0, 12), packs: undefined });
        setItems(migrated.slice(0, 12));
      })();
    } else {
      setItems(existing);
    }
  }, []);

  async function cut() {
    if (busy === "cut") return;
    setBusy("cut");
    setNote("Generating key… This can take a few seconds. Do not close the tab.");
    try {
      await new Promise((resolve) => window.setTimeout(resolve, 0));
      const next = generateVaultKeys() as Keys;
      const saved = readStored();
      writeStored({ ...saved, keys: next, ack: false });
      setKeys(next);
      setAck(false);
      setPending(null);
      download("vault-keys.json", JSON.stringify(next, null, 2));
      setNote("vault-keys.json downloaded. It was not uploaded. Save a copy outside this browser before you seal. Lose it and the sealed file cannot be opened. A Midnight wallet key cannot open it.");
    } catch (cause) {
      setNote(cause instanceof Error ? cause.message : "The key was not generated. Press Cut a vault key to try again. Nothing was saved.");
    } finally {
      setBusy("");
    }
  }

  function acceptAck(checked: boolean) {
    setAck(checked);
    const saved = readStored();
    writeStored({ ...saved, ack: checked });
  }

  async function seal() {
    const file = pending;
    if (!file || !keys || !ack) return;
    if (vaultMode(file.size) === "too-large") {
      setNote("Over 64 MB. Nothing was sealed and nothing was kept. This browser will not hash a larger file. Midnight cannot store the file either.");
      return;
    }
    const mode = vaultMode(file.size);
    const isManifest = mode === "fingerprint";
    setBusy("seal");
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      let plain = bytes;
      let name = file.name;
      let mime = file.type || "application/octet-stream";
      if (isManifest) {
        const manifest = fingerprintManifest(file.name, mime, bytes);
        plain = new TextEncoder().encode(manifest);
        name = `${file.name}.manifest`;
        mime = "application/json";
      }
      const pack = await sealVault({
        name,
        mime,
        bytes: plain,
        recipientPublicKey: keys.kemPublicKey,
        signerPublicKey: keys.dsaPublicKey,
        signerSecretKey: keys.dsaSecretKey,
        xPublicKey: keys.xPublicKey,
        slhPublicKey: keys.slhPublicKey,
        slhSecretKey: keys.slhSecretKey,
      }) as Pack;
      const id = newId();
      await putPack(id, pack);
      const item: Item = { id, name, plainBytes: isManifest ? bytes.length : plain.length, isManifest };
      const next = [item, ...items].slice(0, 12);
      const saved = readStored();
      writeStored({ ...saved, keys, items: next, ack });
      setItems(next);
      const base = file.name.replace(/\.[^.]+$/, "") || "file";
      download(isManifest ? `${base}.manifest.qvault` : `${base}.qvault`, JSON.stringify(pack));
      setPending(null);
      setNote(isManifest
        ? `${file.name} was not encrypted and was not kept. The download is a sealed fingerprint of ${bytes.length} bytes. Keep the original file yourself. Opening this manifest does not restore it. Midnight, if you store, records only the package hash.`
        : `${file.name} is encrypted and kept in this browser. ${plain.length} bytes. A .qvault was also downloaded. Midnight does not have the file. Store records only the package hash, paid by the operator desk.`);
    } catch (cause) {
      setNote(cause instanceof Error ? cause.message : "The file was not sealed.");
    } finally {
      setBusy("");
    }
  }

  async function store(item: Item, again = false) {
    if (item.tx && !again) {
      setNote("This package hash is already recorded. Nothing was sent. Pay for another seal only if you intend a second desk-paid record.");
      return;
    }
    setBusy("store");
    try {
      const pack = await getPack(item.id);
      if (!pack) {
        setNote("This browser no longer has that package. Import is not available for a missing .qvault. Nothing was sent.");
        return;
      }
      const digest = `sha384:${packSha384(pack)}`;
      const sealed = await sealOnMidnight({
        deskId: "vault",
        kind: "vault",
        label: "vault package",
        evidenceDigest: digest,
      }, true);
      if (!sealed.ok || !sealed.tx) {
        setNote(`${sealed.detail || "Midnight did not store this vault."} The operator desk signs and pays this store. Your wallet does not. The package is still in this browser.`);
        return;
      }
      const next = items.map((row) => row.id === item.id ? { ...row, packSha: digest, tx: sealed.tx, url: sealed.url, statement: sealed.statement } : row);
      const saved = readStored();
      writeStored({ ...saved, keys: keys ?? saved.keys, items: next, ack, lastTx: sealed.tx, lastUrl: sealed.url, lastStatement: sealed.statement });
      setItems(next);
      setLast({ tx: sealed.tx, url: sealed.url, statement: sealed.statement });
      setNote(`Desk signed and paid a Preview seal. The contract records ${digest}. File bytes were not sent. This is not your wallet's signature and it is not a tNIGHT transfer.`);
    } catch (cause) {
      setNote(cause instanceof Error ? cause.message : "Midnight did not store this vault.");
    } finally {
      setBusy("");
    }
  }

  async function openPack(item: Item) {
    if (!keys) {
      setNote("Import vault-keys.json first. The package does not open without it.");
      return;
    }
    setBusy("open");
    try {
      const pack = await getPack(item.id);
      if (!pack) {
        setNote("This browser no longer has that package. Nothing was opened.");
        return;
      }
      const opened = await openVault(pack, keys);
      if (!opened.ok) {
        setNote(opened.detail);
        return;
      }
      const url = URL.createObjectURL(new Blob([opened.bytes.slice()], { type: opened.mime || "application/octet-stream" }));
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = opened.name || "opened";
      anchor.click();
      URL.revokeObjectURL(url);
      setNote(item.isManifest
        ? `Opened the fingerprint for ${item.name}, not the original file. ${opened.bytes.length} bytes of manifest. The original file is not in this vault and cannot be recovered from Midnight.`
        : `${opened.name} opened. ${opened.bytes.length} bytes. The vault key decrypted it in this browser. Midnight was not asked to decrypt it.`);
    } catch (cause) {
      setNote(cause instanceof Error ? cause.message : "This key cannot open that package.");
    } finally {
      setBusy("");
    }
  }

  async function importPack(raw: string) {
    let pack: Pack;
    try {
      pack = JSON.parse(raw) as Pack;
    } catch {
      setNote("That file is not a .qvault. Nothing was imported.");
      return;
    }
    if (!pack || typeof pack.ciphertext !== "string" || typeof pack.v !== "string") {
      setNote("That file is not a sealed .qvault. The vault key was not asked for. Nothing was imported.");
      return;
    }
    const id = newId();
    try {
      await putPack(id, pack);
    } catch (cause) {
      setNote(cause instanceof Error ? cause.message : "This browser refused to keep that package.");
      return;
    }
    const name = String(pack.name || "imported.qvault");
    const item: Item = {
      id,
      name,
      plainBytes: Number(pack.plainBytes || 0),
      isManifest: name.endsWith(".manifest"),
    };
    const next = [item, ...items].slice(0, 12);
    const saved = readStored();
    writeStored({ ...saved, items: next, ack });
    setItems(next);
    setNote("Sealed package imported into this browser. It was already ciphertext. The key was not in that file and was not sent. This site is not required to keep the .qvault you already downloaded.");
  }

  async function downloadPack(item: Item) {
    const pack = await getPack(item.id);
    if (!pack) {
      setNote("This browser no longer has that package. Nothing was downloaded.");
      return;
    }
    const base = item.name.replace(/\.[^.]+$/, "") || "file";
    download(item.isManifest ? `${base}.manifest.qvault` : `${base}.qvault`, JSON.stringify(pack));
    setNote("Downloaded the sealed package again. Keep it with vault-keys.json, not on this website. Vercel does not have a copy.");
  }

  async function pinLocal(item: Item) {
    const pack = await getPack(item.id);
    if (!pack) {
      setNote("This browser no longer has that package. Nothing was pinned.");
      return;
    }
    setBusy("pin");
    const endpoints = ["http://127.0.0.1:5001/api/v0/add?cid-version=1", "http://localhost:5001/api/v0/add?cid-version=1"];
    let detail = "No IPFS node answered on port 5001.";
    try {
      for (const url of endpoints) {
        const body = new FormData();
        body.append("file", new Blob([JSON.stringify(pack)], { type: "application/json" }), `${item.name}.qvault`);
        try {
          const res = await fetch(url, { method: "POST", body });
          const text = await res.text();
          if (!res.ok) {
            detail = `Local IPFS answered HTTP ${res.status}. The ciphertext was not pinned.`;
            continue;
          }
          const row = text.trim().split("\n").filter(Boolean).pop() || "";
          const parsed = JSON.parse(row) as { Hash?: string };
          if (!parsed.Hash) {
            detail = "Local IPFS did not return a content id. Nothing was recorded.";
            continue;
          }
          const next = items.map((rowItem) => rowItem.id === item.id ? { ...rowItem, cid: parsed.Hash } : rowItem);
          const saved = readStored();
          writeStored({ ...saved, items: next, ack });
          setItems(next);
          setNote(`Ciphertext pinned on your IPFS node as ${parsed.Hash}. The vault key was not pinned. A public gateway can fetch the ciphertext later. It still cannot open it. Midnight was not asked to store the bytes.`);
          return;
        } catch {
          detail = "No IPFS node on this computer. Install one and leave the API at http://127.0.0.1:5001. Public IPFS will not accept this upload from the page.";
        }
      }
      setNote(`${detail} The .qvault file on your disk is the copy that survives this site. Midnight cannot store the file: one transaction may permanently write about 32 KB, and the transaction itself cannot exceed 1 MB.`);
    } finally {
      setBusy("");
    }
  }

  function lock() {
    const saved = readStored();
    const next: Stored = { ...saved, ack: false };
    delete next.keys;
    writeStored(next);
    setKeys(null);
    setAck(false);
    setPending(null);
    setNote("Locked. The key is no longer in this browser. Sealed packages stay here, and the .qvault on your disk is unchanged. Nothing was sent to Vercel or Midnight. Import vault-keys.json to unlock.");
  }

  function importKeys(raw: string) {
    try {
      const parsed = JSON.parse(raw) as Keys;
      if (!parsed.kemSecretKey || !parsed.dsaSecretKey) throw new Error("That file is not vault-keys.json.");
      const saved = readStored();
      writeStored({ ...saved, keys: parsed, ack: true });
      setKeys(parsed);
      setAck(true);
      setNote("Unlocked in this browser. This is not an account and nothing was sent. Lock removes the key from this browser only. The .qvault on your disk stays. A Midnight key still cannot open the package.");
    } catch (cause) {
      setNote(cause instanceof Error ? cause.message : "That is not a vault key file.");
    }
  }

  const pendingMode = !pending
    ? "No file selected."
    : vaultMode(pending.size) === "too-large"
      ? `${pending.name} is over 64 MB. It will not be sealed, hashed, or kept.`
      : vaultMode(pending.size) === "fingerprint"
        ? `${pending.name} is over 8 MB. Fingerprint only. This is not encrypted storage and cannot restore the file.`
        : `${pending.name} is within 8 MB. This seals an encrypted copy the offline opener can restore. You still need vault-keys.json.`;

  return (
    <section className="border border-ink p-3" data-testid="midnight-vault">
      <p className="font-mono text-xs tracking-widest text-muted uppercase">Vault · Midnight Preview</p>
      <h2 className="mt-1 font-serif text-2xl">Unlock with your key. Open the file here.</h2>
      <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm" data-testid="vault-session">
        <li>Unlock means import vault-keys.json. There is no account on this site and no password checked by Vercel.</li>
        <li>Restore means import the .qvault. That file is ciphertext. It does not contain the key.</li>
        <li>Open decrypts in this browser. Midnight is not asked. The operator cannot open it. If this site is gone, use the published opener: <span className="font-mono text-xs">node open-vault.mjs file.qvault vault-keys.json restored.bin</span>. Package first, then the key. The other script in this repository takes the key first. Do not mix the two orders.</li>
        <li>Lock removes the key from this browser only. It does not delete the .qvault on your disk.</li>
      </ol>
      <p className="mt-2 border border-line px-2 py-2 text-sm" data-testid="vault-loss-warning">
        Save vault-keys.json before you seal. If that file is lost, or this browser's site data is cleared and you have no copy, the sealed file cannot be opened. This site cannot recover it. A Midnight address, a forgotten wallet phrase, or a stolen chain key cannot open it either. Preview testnet. Not audited. Not custody.
      </p>
      <p className="mt-2 border border-line px-2 py-2 text-sm" data-testid="vault-fingerprint-rule">
        Over 8 MB is a fingerprint only. It is not an encrypted copy, it is not stored, and it cannot be restored into the file. The original file must stay with you. A Midnight hash cannot bring it back.
      </p>
      <p className="mt-2 text-sm" data-testid="vault-durability">
        This website is not the vault. A Vercel block does not delete a .qvault you already saved, and it does not delete a Midnight package hash already recorded. Midnight keeps the hash, not the file. One local IPFS pin is one computer, not a replica and not a backup. The key never goes to IPFS or to Midnight. Preview. Not audited. Not sized for thousands of users. Not a promise of protection for years.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className="min-h-11 border border-ink px-3 font-mono text-xs" onClick={() => void cut()} disabled={busy === "cut"} data-testid="vault-cut">
          {busy === "cut" ? "Generating key…" : keys ? "Cut a new vault key" : "Cut a vault key"}
        </button>
        <label className="min-h-11 border border-ink px-3 py-2 font-mono text-xs">
          {keys ? "Unlock a different key" : "Unlock"}
          <input className="sr-only" type="file" accept="application/json" data-testid="vault-import-key" onChange={async (event) => {
            const file = event.target.files?.[0];
            if (file) importKeys(await file.text());
            event.target.value = "";
          }} />
        </label>
        <button type="button" className="min-h-11 border border-line px-3 font-mono text-xs" disabled={!keys} onClick={lock} data-testid="vault-lock">
          Lock
        </button>
        <label className="min-h-11 border border-line px-3 py-2 font-mono text-xs">
          Restore .qvault
          <input className="sr-only" type="file" accept="application/json,.qvault" data-testid="vault-import-pack" onChange={async (event) => {
            const file = event.target.files?.[0];
            if (file) await importPack(await file.text());
            event.target.value = "";
          }} />
        </label>
      </div>
      <p className="mt-2 font-mono text-xs" data-testid="vault-unlocked">{keys ? `Unlocked. Fingerprint ${keys.dsaPublicKey.slice(0, 16)}… The key is in this browser, not on the server.` : "Locked. Import vault-keys.json to unlock. No account is required."}</p>
      <label className="mt-3 flex items-start gap-2 text-sm" data-testid="vault-ack">
        <input type="checkbox" className="mt-1" checked={ack} disabled={!keys || busy === "cut"} onChange={(event) => acceptAck(event.target.checked)} />
        <span>I saved vault-keys.json outside this browser. I understand a lost key means a lost file, and that Midnight cannot open it.</span>
      </label>
      <label className="mt-3 block text-sm">
        File
        <input className="mt-1 block w-full" type="file" disabled={!keys || !ack || busy !== ""} data-testid="vault-file" onChange={(event) => setPending(event.target.files?.[0] ?? null)} />
      </label>
      <p className="mt-2 text-sm" data-testid="vault-mode">{pendingMode}</p>
      <button type="button" className="mt-2 min-h-11 border border-ink px-3 font-mono text-xs" disabled={!pending || !keys || !ack || busy !== "" || vaultMode(pending?.size ?? 0) === "too-large"} data-testid="vault-seal" onClick={() => void seal()}>
        {busy === "seal"
          ? "Working…"
          : !pending
            ? "Seal encrypted copy"
            : vaultMode(pending.size) === "too-large"
              ? "Too large — nothing will be sealed"
              : vaultMode(pending.size) === "fingerprint"
                ? "Make a fingerprint — not a recoverable file"
                : "Seal encrypted copy"}
      </button>
      <p className="mt-2 text-sm" data-testid="vault-note">{busy && busy !== "seal" ? `Working: ${busy}` : note}</p>
      <p className="mt-1 text-sm" data-testid="vault-payer">
        Store on Midnight is signed and paid by the operator desk. Your Lace or 1AM wallet does not sign it and does not pay for it. The contract records the package hash only. A tNIGHT self-transfer on this page is a different action and does not store or verify the vault.
      </p>
      {last.tx ? (
        <p className="mt-2 break-all text-sm" data-testid="vault-tx">
          Last desk store <a className="underline" href={last.url || `https://midnight-preview.subscan.io/extrinsic/0x${last.tx}`} target="_blank" rel="noreferrer">{last.tx}</a>
          {last.statement ? `. Statement ${last.statement}. Match this hash in the contract state. The file is not in the transaction.` : ""}
        </p>
      ) : null}
      <ul className="mt-3 divide-y divide-line border border-line">
        {items.length === 0 ? <li className="px-3 py-2 text-sm">No sealed file in this browser yet.</li> : items.map((item) => (
          <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
            <span className="break-all text-sm">
              {item.name} · {item.plainBytes} bytes · {item.isManifest ? "fingerprint only, file not kept" : "encrypted copy kept here"}
              {item.cid ? <> · <a className="underline" href={`https://ipfs.io/ipfs/${item.cid}`} target="_blank" rel="noreferrer">ipfs {item.cid}</a></> : null}
              {item.tx ? " · desk seal recorded" : ""}
            </span>
            <span className="flex flex-wrap gap-2">
              <button type="button" className="min-h-11 border border-line px-2 font-mono text-xs" disabled={busy !== ""} onClick={() => void downloadPack(item)}>Download</button>
              <button type="button" className="min-h-11 border border-line px-2 font-mono text-xs" disabled={busy !== ""} onClick={() => void pinLocal(item)}>Pin on local IPFS</button>
              <button type="button" className="min-h-11 border border-ink px-2 font-mono text-xs" disabled={busy !== "" || Boolean(item.tx)} onClick={() => void store(item)}>{item.tx ? "Hash recorded" : "Store hash"}</button>
              {item.tx ? <button type="button" className="min-h-11 border border-line px-2 font-mono text-xs" disabled={busy !== ""} onClick={() => void store(item, true)}>Pay for another seal</button> : null}
              <button type="button" className="min-h-11 border border-line px-2 font-mono text-xs" disabled={busy !== "" || !keys} onClick={() => void openPack(item)}>{item.isManifest ? "Open fingerprint" : "Open"}</button>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
