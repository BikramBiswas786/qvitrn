import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { VAULT_DESK_COPY_MAX, VAULT_MAX_PLAIN, generateVaultKeys, packBytes, sealVault, sha384Hex } from "@/lib/qvitrn/vault-core.mjs";

const SLOT = "qvitrn.vault.browser.v1";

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

function readKeys(): Keys | null {
  try {
    const parsed = JSON.parse(localStorage.getItem(SLOT) || "{}") as { keys?: Keys };
    if (!parsed.keys?.kemSecretKey || !parsed.keys.dsaSecretKey) return null;
    return parsed.keys;
  } catch {
    return null;
  }
}

function saveKeys(keys: Keys) {
  let prev: Record<string, unknown> = {};
  try {
    prev = JSON.parse(localStorage.getItem(SLOT) || "{}") as Record<string, unknown>;
  } catch {
    prev = {};
  }
  localStorage.setItem(SLOT, JSON.stringify({ ...prev, keys }));
}

function downloadBlob(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

function fingerprint(keys: Keys): string {
  const pub = [keys.kemPublicKey, keys.xPublicKey ?? "", keys.dsaPublicKey, keys.slhPublicKey ?? ""].join("\n");
  return sha384Hex(new TextEncoder().encode(pub));
}

export function FileVault({ line }: { line: string }) {
  const [keys, setKeys] = useState<Keys | null>(null);
  const [file, setFile] = useState<{ name: string; mime: string; bytes: Uint8Array } | null>(null);
  const [pack, setPack] = useState<Record<string, unknown> | null>(null);
  const [saveUrl, setSaveUrl] = useState("");
  const [saveName, setSaveName] = useState("file.qvault");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setKeys(readKeys());
  }, []);

  function cut() {
    const next = generateVaultKeys();
    saveKeys(next);
    setKeys(next);
    setError("");
    const blob = new Blob([JSON.stringify(next, null, 2)], { type: "application/json" });
    downloadBlob("vault-keys.json", blob);
    setNote("Key cut in this browser. It is the same key the vault page uses. Save vault-keys.json if the download was blocked. It was not uploaded.");
  }

  async function seal() {
    if (!keys || !file) return;
    setBusy(true);
    setError("");
    try {
      const next = await sealVault({
        name: file.name,
        mime: file.mime,
        bytes: file.bytes,
        recipientPublicKey: keys.kemPublicKey,
        signerPublicKey: keys.dsaPublicKey,
        signerSecretKey: keys.dsaSecretKey,
        xPublicKey: keys.xPublicKey,
        slhPublicKey: keys.slhPublicKey,
        slhSecretKey: keys.slhSecretKey,
      });
      setPack(next);
      const base = file.name.replace(/\.[^.]+$/, "") || "file";
      const name = `${base}.qvault`;
      const blob = new Blob([JSON.stringify(next)], { type: "application/json" });
      setSaveName(name);
      setSaveUrl((old) => {
        if (old) URL.revokeObjectURL(old);
        return URL.createObjectURL(blob);
      });
      downloadBlob(name, blob);
      const kept = (() => {
        try {
          const prev = JSON.parse(localStorage.getItem(SLOT) || "{}") as Record<string, unknown>;
          localStorage.setItem(SLOT, JSON.stringify({ ...prev, pack: next }));
          return true;
        } catch {
          return false;
        }
      })();
      setNote(kept ? `Sealed ${file.bytes.length} bytes. The ciphertext is in ${name}. This page did not upload the plaintext.` : `Sealed ${file.bytes.length} bytes. The package is too large for the browser copy. Save ${name} now.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  const packageBytes = pack ? (packBytes(pack) as Uint8Array).length : 0;

  return (
    <section className="flex flex-col gap-3 border border-ink p-4" data-testid="file-vault">
      <h2 className="font-serif text-2xl">Seal the file, not only the hash</h2>
      <p className="font-mono text-xs tracking-widest text-muted uppercase">{line}</p>
      <p className="text-sm" data-testid="file-vault-price">
        Local seal and open: 0. The public receipt on this page is still priced above. A chain copy of this ciphertext is 1 HBAR on the vault page, and only if the package is at most {VAULT_DESK_COPY_MAX.toLocaleString()} bytes.
      </p>
      <p className="text-sm text-muted">
        AES-256-GCM, wrapped with ML-KEM-768 and X25519, signed with ML-DSA-65 and SLH-DSA-SHA2-128s. The .qvault holds the ciphertext. Without vault-keys.json it does not open, including for us. The Hedera account, if you later pay 1 HBAR, is still a classical key. Cap {(VAULT_MAX_PLAIN / (1024 * 1024)).toFixed(0)} MB.{" "}
        <Link to="/vault" className="underline">
          Open on the vault page
        </Link>
        .
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="border border-ink px-3 py-2 font-mono text-sm" onClick={cut} data-testid="file-vault-key">
          {keys ? "Cut a new vault key" : "Cut a vault key"}
        </button>
        {keys ? <p className="self-center font-mono text-xs">Fingerprint {fingerprint(keys).slice(0, 16)}…</p> : <p className="self-center font-mono text-xs text-muted">No vault key in this browser.</p>}
      </div>
      <input
        type="file"
        className="font-mono text-sm"
        data-testid="file-vault-file"
        onChange={async (event) => {
          const item = event.target.files?.[0];
          if (!item) return;
          setFile({ name: item.name, mime: item.type || "application/octet-stream", bytes: new Uint8Array(await item.arrayBuffer()) });
          setPack(null);
          setError("");
        }}
      />
      <div className="flex flex-wrap gap-2">
        <button type="button" className="border border-ink bg-ink px-4 py-2 font-mono text-sm text-paper disabled:opacity-40" disabled={!keys || !file || busy} onClick={() => void seal()} data-testid="file-vault-seal">
          {busy ? "Sealing…" : "Seal into .qvault"}
        </button>
        {saveUrl ? (
          <a className="border border-ink px-4 py-2 font-mono text-sm" href={saveUrl} download={saveName} data-testid="file-vault-save">
            Save {saveName}
          </a>
        ) : null}
      </div>
      {pack && file ? (
        <table className="text-sm" data-testid="file-vault-invoice">
          <tbody>
            <tr>
              <td className="pr-4 font-mono text-xs">File</td>
              <td>{file.name}</td>
            </tr>
            <tr>
              <td className="pr-4 font-mono text-xs">Plain</td>
              <td>{file.bytes.length.toLocaleString()} bytes</td>
            </tr>
            <tr>
              <td className="pr-4 font-mono text-xs">Package</td>
              <td>{packageBytes.toLocaleString()} bytes</td>
            </tr>
            <tr>
              <td className="pr-4 font-mono text-xs">Local seal</td>
              <td>0</td>
            </tr>
            <tr>
              <td className="pr-4 font-mono text-xs">Chain copy</td>
              <td>{packageBytes <= VAULT_DESK_COPY_MAX ? "1 HBAR on the vault page, if you pay" : "over the desk copy cap; keep the .qvault"}</td>
            </tr>
          </tbody>
        </table>
      ) : null}
      {note ? <p className="font-mono text-xs">{note}</p> : null}
      {error ? <p className="text-sm text-red-700">{error}</p> : null}
    </section>
  );
}
