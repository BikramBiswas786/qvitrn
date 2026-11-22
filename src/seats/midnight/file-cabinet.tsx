import { useEffect, useState } from "react";

const DB_NAME = "qv-midnight-cabinet";
const STORE = "files";

type Row = { id: string; name: string; size: number; at: string; salt: string; iv: string; cipher: string };

function fresh(length: number) {
  const buffer = new ArrayBuffer(length);
  return new Uint8Array(buffer);
}

function b64(bytes: Uint8Array) {
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text);
}

function fromB64(text: string) {
  const raw = atob(text);
  const buffer = new ArrayBuffer(raw.length);
  const out = new Uint8Array(buffer);
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

function openDb() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: "id" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function readRows() {
  const db = await openDb();
  return new Promise<Row[]>((resolve, reject) => {
    const request = db.transaction(STORE).objectStore(STORE).getAll();
    request.onsuccess = () => resolve((request.result as Row[]) || []);
    request.onerror = () => reject(request.error);
  });
}

async function writeRow(row: Row) {
  const db = await openDb();
  return new Promise<void>((resolve, reject) => {
    const request = db.transaction(STORE, "readwrite").objectStore(STORE).put(row);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

async function dropRow(id: string) {
  const db = await openDb();
  return new Promise<void>((resolve, reject) => {
    const request = db.transaction(STORE, "readwrite").objectStore(STORE).delete(id);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

async function keyFrom(passphrase: string, salt: ArrayBuffer) {
  const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(passphrase), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations: 120_000, hash: "SHA-256" },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

export function MidnightFileCabinet() {
  const [rows, setRows] = useState<Row[]>([]);
  const [passphrase, setPassphrase] = useState("");
  const [note, setNote] = useState("Nothing has been stored on Midnight. This list is this browser only.");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void readRows().then(setRows).catch(() => setNote("This browser refused local storage. Nothing was uploaded."));
  }, []);

  async function save(file: File | null) {
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) {
      setNote("This cabinet stops at 8 MB. Nothing was stored.");
      return;
    }
    if (passphrase.trim().length < 8) {
      setNote("Use a passphrase of at least 8 characters. It is not a wallet seed, and it is not sent anywhere.");
      return;
    }
    setBusy(true);
    try {
      const salt = fresh(16);
      const iv = fresh(12);
      crypto.getRandomValues(salt);
      crypto.getRandomValues(iv);
      const key = await keyFrom(passphrase, salt.buffer);
      const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, await file.arrayBuffer()));
      const row: Row = {
        id: crypto.randomUUID(),
        name: file.name,
        size: file.size,
        at: new Date().toISOString(),
        salt: b64(salt),
        iv: b64(iv),
        cipher: b64(cipher),
      };
      await writeRow(row);
      setRows(await readRows());
      setNote(`${file.name} is encrypted in this browser. Midnight Preview does not have the bytes. Clearing site data deletes the only copy.`);
    } catch (cause) {
      setNote(cause instanceof Error ? cause.message : "The file was not stored.");
    } finally {
      setBusy(false);
    }
  }

  async function open(row: Row) {
    if (passphrase.trim().length < 8) {
      setNote("Type the same passphrase. It never left this page.");
      return;
    }
    setBusy(true);
    try {
      const key = await keyFrom(passphrase, fromB64(row.salt).buffer);
      const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64(row.iv) }, key, fromB64(row.cipher));
      const url = URL.createObjectURL(new Blob([plain]));
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = row.name;
      anchor.click();
      URL.revokeObjectURL(url);
      setNote(`${row.name} opened in this browser. The Midnight contract was not asked.`);
    } catch {
      setNote("That passphrase does not open this file. Nothing was sent.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="border border-ink p-3" data-testid="midnight-cabinet">
      <p className="font-mono text-xs tracking-widest text-muted uppercase">Browser cabinet · not a chain store</p>
      <h2 className="mt-1 font-serif text-2xl">Keep a file here. Midnight does not.</h2>
      <p className="mt-2 text-sm">
        This is the vault on this seat. The ciphertext stays in this browser. It is not a Hedera file, and it is not written into a Preview contract. The epoch above can still seal the hash. Lose the passphrase or clear site data and the file is gone. There is no operator copy.
      </p>
      <label className="mt-3 block text-sm">
        Cabinet passphrase
        <input className="mt-1 block w-full border border-line bg-paper px-2 py-1" type="password" autoComplete="new-password" value={passphrase} onChange={(event) => setPassphrase(event.target.value)} />
      </label>
      <label className="mt-3 block text-sm">
        File, up to 8 MB
        <input className="mt-1 block w-full" type="file" disabled={busy} onChange={(event) => void save(event.target.files?.[0] ?? null)} />
      </label>
      <p className="mt-2 text-sm" data-testid="cabinet-note">{note}</p>
      <ul className="mt-3 divide-y divide-line border border-line">
        {rows.length === 0 ? <li className="px-3 py-2 text-sm">No file in this browser yet.</li> : rows.map((row) => (
          <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
            <span className="text-sm">{row.name} · {row.size} bytes</span>
            <span className="flex gap-2">
              <button type="button" className="min-h-11 border border-ink px-2 font-mono text-xs" disabled={busy} onClick={() => void open(row)}>Open</button>
              <button type="button" className="min-h-11 border border-line px-2 font-mono text-xs" disabled={busy} onClick={() => void dropRow(row.id).then(() => readRows().then(setRows))}>Delete here</button>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
