import { useState } from "react";
import { openVault, packSha384 } from "@/lib/qvitrn/vault-core.mjs";

const OPENER = "https://github.com/BikramBiswas786/qvitrn/blob/main/public/tools/open-vault.mjs";

/**
 * Opens a downloaded .qvault with a downloaded vault-keys.json.
 * No request leaves the browser. The website is not the copy of the file.
 */
export function VaultRestore() {
  const [note, setNote] = useState("Choose the sealed package and the key file. Neither one is uploaded.");
  const [busy, setBusy] = useState(false);
  const [packFile, setPackFile] = useState<File | null>(null);
  const [keyFile, setKeyFile] = useState<File | null>(null);

  async function openNow() {
    if (!packFile || !keyFile || busy) return;
    setBusy(true);
    setNote("Opening in this browser. Nothing is being sent.");
    try {
      const pack = JSON.parse(await packFile.text()) as { name?: string; v?: string };
      const keys = JSON.parse(await keyFile.text()) as { kemSecretKey?: string };
      if (!pack || typeof pack !== "object" || !pack.v) {
        setNote("That is not a .qvault. Nothing was opened.");
        return;
      }
      if (!keys?.kemSecretKey) {
        setNote("That is not vault-keys.json. Nothing was opened.");
        return;
      }
      const digest = `sha384:${packSha384(pack)}`;
      const opened = await openVault(pack, keys);
      if (!opened.ok) {
        setNote(`${opened.detail} Package hash ${digest}. The file was not written.`);
        return;
      }
      const manifest = String(opened.name || "").endsWith(".manifest");
      const blob = new Blob([opened.bytes.slice()], { type: opened.mime || "application/octet-stream" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = opened.name || "restored.bin";
      anchor.click();
      URL.revokeObjectURL(url);
      setNote(manifest
        ? `Downloaded ${opened.name}. ${opened.bytes.length} bytes. sha384 ${opened.plainSha384}. This is a fingerprint manifest, not the original file. Package hash ${digest}.`
        : `Downloaded ${opened.name}. ${opened.bytes.length} bytes. sha384 ${opened.plainSha384}. Package hash ${digest}. Midnight was not asked to decrypt this.`);
    } catch {
      setNote("Those files could not be read. Nothing was opened and nothing was sent.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-md border border-line-dark p-3" data-testid="vault-restore">
      <p className="font-mono text-[11px] tracking-widest text-copper uppercase">Open a saved vault · no website required after you have the files</p>
      <h2 className="mt-1 font-serif text-3xl">Restore the file from the package and the key.</h2>
      <p className="mt-2 text-sm">
        The sealed file is the <span className="font-mono">.qvault</span> you downloaded. The only opener is <span className="font-mono">vault-keys.json</span>. This page reads both in the browser and does not upload them. If this site is gone, the same two files still open with the script you already saved, or from <a className="underline" href={OPENER}>the copy on GitHub</a>. Midnight stores a package hash, not the file, so the chain cannot restore it.
      </p>
      <ul className="mt-3 list-disc pl-5 text-sm">
        <li>A file over 8 MB was sealed only as a fingerprint. Opening that manifest does not bring the original file back.</li>
        <li>Lose <span className="font-mono">vault-keys.json</span> and nobody can open the package. A Lace or 1AM key does not open it. This page cannot replace a lost key.</li>
        <li>The encryption is AES-256-GCM. The key wrap is ML-KEM-768 and X25519. The package is signed by ML-DSA-65 and SLH-DSA-SHA2-128s. That is what the file carries. It is not a promise that every future attack fails.</li>
      </ul>
      <label className="mt-3 block text-sm">
        Sealed package
        <input className="mt-1 block w-full" type="file" accept=".qvault,application/json" data-testid="restore-pack" onChange={(event) => setPackFile(event.target.files?.[0] ?? null)} />
      </label>
      <label className="mt-3 block text-sm">
        Key file
        <input className="mt-1 block w-full" type="file" accept=".json,application/json" data-testid="restore-key" onChange={(event) => setKeyFile(event.target.files?.[0] ?? null)} />
      </label>
      <button type="button" className="mt-3 min-h-11 border border-ink px-3 font-mono text-xs" disabled={!packFile || !keyFile || busy} onClick={() => void openNow()} data-testid="restore-open">
        {busy ? "Opening…" : "Open and download"}
      </button>
      <p className="mt-2 text-sm" data-testid="restore-note">{note}</p>
      <p className="mt-2 font-mono text-xs">
        Offline, after <span className="break-all">npm i @noble/post-quantum@0.7.1 @noble/hashes@2.4.0 @noble/curves@1.9.1</span>: node open-vault.mjs file.qvault vault-keys.json restored.bin
      </p>
      <p className="mt-1 text-sm">
        Save <a className="underline" href="/tools/open-vault.mjs">open-vault.mjs</a> and check <a className="underline" href="/tools/open-vault.sha384">open-vault.sha384</a> while this site is still up. The script does not call this site.
      </p>
    </section>
  );
}
