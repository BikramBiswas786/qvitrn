import { useEffect, useState } from "react";
import { generateVaultKeys, openVault, packSha384, sealVault } from "@/lib/qvitrn/vault-core.mjs";
import { sealOnMidnight } from "@/lib/midnight/desk-client";
import { midnightWalletConnected } from "./wallet";

const SLOT = "qv-midnight-vault@1";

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

type Stored = { keys?: Keys; packs?: Pack[]; lastTx?: string; lastUrl?: string; lastStatement?: string };

function readStored(): Stored {
  try {
    const parsed = JSON.parse(localStorage.getItem(SLOT) || "{}") as Stored;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeStored(next: Stored) {
  localStorage.setItem(SLOT, JSON.stringify(next));
}

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function MidnightFileCabinet() {
  const [keys, setKeys] = useState<Keys | null>(null);
  const [packs, setPacks] = useState<Pack[]>([]);
  const [note, setNote] = useState("Cut a vault key, seal a file, then store the package hash on Midnight Preview.");
  const [busy, setBusy] = useState("");
  const [last, setLast] = useState<{ tx?: string; url?: string; statement?: string }>({});

  useEffect(() => {
    const saved = readStored();
    setKeys(saved.keys ?? null);
    setPacks(saved.packs ?? []);
    setLast({ tx: saved.lastTx, url: saved.lastUrl, statement: saved.lastStatement });
  }, []);

  function cut() {
    const next = generateVaultKeys() as Keys;
    const saved = readStored();
    writeStored({ ...saved, keys: next });
    setKeys(next);
    download("vault-keys.json", JSON.stringify(next, null, 2));
    setNote("Vault key cut in this tab. vault-keys.json downloaded. It was not uploaded. Lose it and the sealed file cannot be opened.");
  }

  async function seal(file: File | null) {
    if (!file || !keys) return;
    const isLarge = file.size > 8 * 1024 * 1024;
    if (file.size > 64 * 1024 * 1024) {
      setNote("Cap for this browser is 64 MB. Larger files can be hashed offline and the hash sealed the same way. Nothing was sealed.");
      return;
    }
    setBusy("seal");
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (isLarge) {
        // Large path: seal a small manifest that commits to the file hash. The bytes never enter the package.
        const { sha384 } = await import("@noble/hashes/sha2.js");
        const { bytesToHex } = await import("@noble/hashes/utils.js");
        const realHash = bytesToHex(sha384(bytes));
        const manifest = JSON.stringify({
          v: "q-vitrn/vault-manifest@1",
          name: file.name,
          mime: file.type || "application/octet-stream",
          plainBytes: bytes.length,
          plainSha384: realHash,
          note: "Commitment only. The file bytes are not in this package and are not on Midnight.",
        });
        const pack = await sealVault({
          name: `${file.name}.manifest`,
          mime: "application/json",
          bytes: new TextEncoder().encode(manifest),
          recipientPublicKey: keys.kemPublicKey,
          signerPublicKey: keys.dsaPublicKey,
          signerSecretKey: keys.dsaSecretKey,
          xPublicKey: keys.xPublicKey,
          slhPublicKey: keys.slhPublicKey,
          slhSecretKey: keys.slhSecretKey,
        }) as Pack;
        (pack as any).isManifest = true;
        (pack as any).plainBytes = bytes.length;
        const next = [pack, ...packs].slice(0, 12);
        const saved = readStored();
        writeStored({ ...saved, keys, packs: next });
        setPacks(next);
        const base = file.name.replace(/\.[^.]+$/, "") || "file";
        download(`${base}.manifest.qvault`, JSON.stringify(pack));
        setNote(`${file.name} (${bytes.length} bytes) committed. A sealed manifest was downloaded. The file itself is not in the package and is not on the chain. Store the manifest hash on Midnight if you want the contract to record it.`);
      } else {
        const pack = await sealVault({
          name: file.name,
          mime: file.type || "application/octet-stream",
          bytes,
          recipientPublicKey: keys.kemPublicKey,
          signerPublicKey: keys.dsaPublicKey,
          signerSecretKey: keys.dsaSecretKey,
          xPublicKey: keys.xPublicKey,
          slhPublicKey: keys.slhPublicKey,
          slhSecretKey: keys.slhSecretKey,
        }) as Pack;
        const next = [pack, ...packs].slice(0, 12);
        const saved = readStored();
        writeStored({ ...saved, keys, packs: next });
        setPacks(next);
        const base = file.name.replace(/\.[^.]+$/, "") || "file";
        download(`${base}.qvault`, JSON.stringify(pack));
        setNote(`${file.name} sealed. ${bytes.length} bytes of plaintext became a .qvault. Midnight does not have the bytes until you press Store on Midnight (and even then only the package hash is stored).`);
      }
    } catch (cause) {
      setNote(cause instanceof Error ? cause.message : "The file was not sealed.");
    } finally {
      setBusy("");
    }
  }

  async function store(pack: Pack) {
    setBusy("store");
    try {
      const digest = `sha384:${packSha384(pack)}`;
      const label = String(pack.name || "vault").slice(0, 80);
      const hasVisitorWallet = midnightWalletConnected();
      const sealed = await sealOnMidnight({
        deskId: "vault",
        kind: "vault",
        label,
        evidenceDigest: digest,
      }, true);
      if (!sealed.ok || !sealed.tx) {
        const extra = hasVisitorWallet
          ? " A visitor wallet is connected, but this store still uses the desk session. Fund the desk or use the faucet for a self-transfer demo."
          : " No visitor wallet is connected. Install Lace or 1AM, switch to Midnight Preview, connect, and fund from the faucet if you want the transfer from your own address. The .qvault stays in this browser either way.";
        setNote((sealed.detail || "Midnight did not store this vault.") + extra);
        return;
      }
      const saved = readStored();
      writeStored({ ...saved, keys: keys ?? saved.keys, packs, lastTx: sealed.tx, lastUrl: sealed.url, lastStatement: sealed.statement });
      setLast({ tx: sealed.tx, url: sealed.url, statement: sealed.statement });
      setNote(`Stored on Midnight Preview. The contract state is the seal of ${digest}. The ciphertext stays in the .qvault. Open the transaction and match the statement.`);
    } catch (cause) {
      setNote(cause instanceof Error ? cause.message : "Midnight did not store this vault.");
    } finally {
      setBusy("");
    }
  }

  async function openPack(pack: Pack) {
    if (!keys) {
      setNote("Cut or import a vault key first. The .qvault does not open without it.");
      return;
    }
    setBusy("open");
    try {
      const opened = await openVault(pack, keys);
      if (!opened.ok) {
        setNote(opened.detail);
        return;
      }
      const url = URL.createObjectURL(new Blob([opened.bytes], { type: opened.mime || "application/octet-stream" }));
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = opened.name || "opened";
      anchor.click();
      URL.revokeObjectURL(url);
      setNote(`${opened.name} opened. ${opened.bytes.length} bytes. Midnight was not asked to decrypt it.`);
    } catch (cause) {
      setNote(cause instanceof Error ? cause.message : "This key cannot open that package.");
    } finally {
      setBusy("");
    }
  }

  function importKeys(raw: string) {
    try {
      const parsed = JSON.parse(raw) as Keys;
      if (!parsed.kemSecretKey || !parsed.dsaSecretKey) throw new Error("That file is not vault-keys.json.");
      const saved = readStored();
      writeStored({ ...saved, keys: parsed });
      setKeys(parsed);
      setNote("Vault key imported into this browser. It was not sent.");
    } catch (cause) {
      setNote(cause instanceof Error ? cause.message : "That is not a vault key file.");
    }
  }

  return (
    <section className="border border-ink p-3" data-testid="midnight-vault">
      <p className="font-mono text-xs tracking-widest text-muted uppercase">Vault · Midnight Preview</p>
      <h2 className="mt-1 font-serif text-2xl">Seal a file. Anchor the package on Midnight.</h2>
      <p className="mt-2 text-sm">
        Up to 8 MB: the file is encrypted into a .qvault (AES-256-GCM, ML-KEM-768 + X25519 wrap, ML-DSA-65 and SLH-DSA-SHA2-128s signatures). Over 8 MB (up to 64 MB in this browser): only a sealed manifest that commits to the file hash is created. In both cases the Midnight contract stores the package hash, not the file. Lose vault-keys.json and nobody can open it — not this site, not a compromised Midnight key.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className="min-h-11 border border-ink px-3 font-mono text-xs" onClick={cut} data-testid="vault-cut">
          {keys ? "Cut a new vault key" : "Cut a vault key"}
        </button>
        <label className="min-h-11 border border-line px-3 py-2 font-mono text-xs">
          Import vault-keys.json
          <input className="sr-only" type="file" accept="application/json" onChange={async (event) => {
            const file = event.target.files?.[0];
            if (file) importKeys(await file.text());
          }} />
        </label>
      </div>
      <p className="mt-2 font-mono text-xs">{keys ? `Key in this browser. Fingerprint ${keys.dsaPublicKey.slice(0, 16)}…` : "No vault key in this browser."}</p>
      <label className="mt-3 block text-sm">
        File (up to 8 MB encrypted, up to 64 MB commitment)
        <input className="mt-1 block w-full" type="file" disabled={!keys || busy !== ""} data-testid="vault-file" onChange={(event) => void seal(event.target.files?.[0] ?? null)} />
      </label>
      <p className="mt-2 text-sm" data-testid="vault-note">{busy ? `Working: ${busy}` : note}</p>
      <p className="mt-1 font-mono text-xs" data-testid="vault-wallet-status">
        Visitor wallet: {midnightWalletConnected() ? "connected" : "not connected"}. Store uses the desk session. Connect Lace or 1AM if you want the transfer from your own address.
      </p>
      {last.tx ? (
        <p className="mt-2 break-all text-sm" data-testid="vault-tx">
          Last store <a className="underline" href={last.url || `https://midnight-preview.subscan.io/extrinsic/0x${last.tx}`} target="_blank" rel="noreferrer">{last.tx}</a>
          {last.statement ? `. Statement ${last.statement}.` : ""}
        </p>
      ) : null}
      <ul className="mt-3 divide-y divide-line border border-line">
        {packs.length === 0 ? <li className="px-3 py-2 text-sm">No sealed file in this browser yet.</li> : packs.map((pack, index) => (
          <li key={`${pack.name}-${index}`} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
            <span className="text-sm">{pack.name || "file"} · {pack.plainBytes ?? "?"} bytes</span>
            <span className="flex gap-2">
              <button type="button" className="min-h-11 border border-ink px-2 font-mono text-xs" disabled={busy !== ""} onClick={() => void store(pack)}>Store on Midnight</button>
              <button type="button" className="min-h-11 border border-line px-2 font-mono text-xs" disabled={busy !== ""} onClick={() => void openPack(pack)}>Open</button>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
