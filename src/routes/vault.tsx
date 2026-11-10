import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { useUserWallet, WalletBar } from "@/components/qvitrn/quick-run";
import { OPERATOR_ID, TOPIC_ID } from "@/lib/qvitrn/constants";
import { OPERATOR_EVM, signPayment, walletProvider } from "@/lib/qvitrn/wallet";
import {
  VAULT_LEDGER_MAX,
  VAULT_MAX_PLAIN,
  generateVaultKeys,
  openVault,
  packSha384,
  sealVault,
  vaultStoreMessage,
} from "@/lib/qvitrn/vault-core.mjs";

export const Route = createFileRoute("/vault")({ component: VaultPage });

const MIRROR = "https://testnet.mirrornode.hedera.com/api/v1";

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

function downloadBlob(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function VaultPage() {
  const w = useUserWallet();
  const [keys, setKeys] = useState<Keys | null>(null);
  const [file, setFile] = useState<{ name: string; mime: string; bytes: Uint8Array } | null>(null);
  const [pack, setPack] = useState<Record<string, unknown> | null>(null);
  const [stored, setStored] = useState<{ fileId?: string; sequence?: string; tx?: string; frozen?: boolean; packSha384?: string } | null>(null);
  const [opened, setOpened] = useState<{ name: string; mime: string; bytes: Uint8Array; plainSha384: string } | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [fileKey, setFileKey] = useState(0);

  function cutKeys() {
    const next = generateVaultKeys();
    setKeys(next);
    setError("");
    downloadBlob("vault-keys.json", new Blob([JSON.stringify(next, null, 2)], { type: "application/json" }));
    setNote("Keys cut in this tab. vault-keys.json is the only copy of the secret. The server never receives it. Reloading this page deletes the tab copy.");
  }

  async function loadKeys(list: FileList | null) {
    const item = list?.[0];
    if (!item) return;
    try {
      const parsed = JSON.parse(await item.text()) as Keys;
      if (!parsed.kemSecretKey || !parsed.dsaSecretKey) throw new Error("That file has no vault secret.");
      setKeys(parsed);
      setError("");
      setNote("Keys loaded in this tab only.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not read the key file.");
    }
  }

  async function pick(list: FileList | null) {
    const item = list?.[0];
    if (!item) return;
    if (item.size === 0) {
      setError("Empty file. There is nothing to seal.");
      return;
    }
    if (item.size > VAULT_MAX_PLAIN) {
      setError(`File is ${item.size} bytes. The cap here is ${VAULT_MAX_PLAIN}.`);
      return;
    }
    setFile({ name: item.name, mime: item.type || "application/octet-stream", bytes: new Uint8Array(await item.arrayBuffer()) });
    setPack(null);
    setOpened(null);
    setStored(null);
    setError("");
  }

  async function sealHere() {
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
      downloadBlob(`${base}.qvault`, new Blob([JSON.stringify(next)], { type: "application/json" }));
      setNote(`Sealed ${file.bytes.length} bytes into the .qvault. The ciphertext is inside that file. Open it with the same vault-keys.json. This server never saw the plaintext.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function storeOnLedger() {
    if (!pack || !w.status?.accountId) return;
    if (Number(pack.plainBytes) > VAULT_LEDGER_MAX) {
      setError(`This file is over ${VAULT_LEDGER_MAX} bytes. Keep the .qvault. The testnet file copy is capped so one click cannot spend the desk's HBAR on a large upload.`);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const sha = packSha384(pack);
      const provider = await walletProvider();
      if (!provider?.request) throw new Error("Connect MetaMask or the browser wallet. This page will not take a private key.");
      const from = w.evm;
      const hash = await provider.request({
        method: "eth_sendTransaction",
        params: [{ from, to: OPERATOR_EVM, value: "0xde0b6b3a7640000" }],
      });
      if (typeof hash !== "string") throw new Error("The wallet did not send 1 HBAR.");
      const paySignature = await signPayment(vaultStoreMessage(sha));
      if (!paySignature) throw new Error("The wallet did not sign the package hash. 1 HBAR may already have moved. Do not pay again until you check HashScan.");
      const res = await fetch("/api/vault", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ op: "put", pack, payer: w.status.accountId, payHash: hash, paySignature }),
      });
      const body = (await res.json()) as { ok?: boolean; detail?: string; fileId?: string; sequence?: string; tx?: string; frozen?: boolean; packSha384?: string };
      if (!body.ok) throw new Error(body.detail || "The desk did not store the package.");
      setStored(body);
      setNote(body.frozen ? "Ciphertext is on a Hedera file with the file key removed. This desk cannot overwrite it." : "Ciphertext is on a Hedera file. The key clear did not succeed, so do not treat the file as frozen.");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function openPack(next: Record<string, unknown>) {
    if (!keys) throw new Error("Load the vault secret first.");
    const openedPack = await openVault(next, keys);
    if (!openedPack.ok) throw new Error(openedPack.detail);
    setOpened({ name: openedPack.name, mime: openedPack.mime, bytes: openedPack.bytes, plainSha384: openedPack.plainSha384 });
    setNote(`Opened ${openedPack.bytes.length} bytes. SHA-384 ${openedPack.plainSha384}.`);
  }

  async function openDownload(list: FileList | null) {
    const item = list?.[0];
    if (!item) return;
    setBusy(true);
    setError("");
    try {
      await openPack(JSON.parse(await item.text()) as Record<string, unknown>);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  function sealAnother() {
    setFile(null);
    setPack(null);
    setOpened(null);
    setStored(null);
    setError("");
    setFileKey((n) => n + 1);
    setNote("Cleared. Cut or load a key, pick another file, and seal again. Disconnect the wallet above if you want a different account.");
  }

  async function openFromLedger(fileId: string) {
    const id = fileId.trim();
    if (!/^0\.0\.[1-9]\d*$/.test(id)) {
      setError("Type the 0.0. file id from step 3. If you never stored this file, open the downloaded .qvault instead. Hedera does not have a copy until that step succeeds.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/vault?file=${encodeURIComponent(id)}`);
      const body = (await res.json()) as { ok?: boolean; detail?: string; pack?: Record<string, unknown> };
      if (!body.ok || !body.pack) throw new Error(body.detail || "No package in that file. Open the .qvault you downloaded.");
      setPack(body.pack);
      await openPack(body.pack);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-4 py-8" data-page="vault">
      <header>
        <p className="font-mono text-xs tracking-widest text-muted uppercase">q-vitrn/vault@1 · Hedera testnet</p>
        <h1 className="mt-1 font-serif text-4xl">Vault</h1>
        <p className="mt-2 text-sm">
          The file goes in. AES-256-GCM encrypts every byte. The AES key is wrapped twice: ML-KEM-768 and X25519. Breaking only one of those does not open the file. ML-DSA-65 and SLH-DSA-SHA2-128s both sign the package. The download is a <span className="font-mono">.qvault</span> that contains the ciphertext, not a hash of a file left behind. Open returns the original bytes. The plaintext never comes to this server.
        </p>
        <p className="mt-2 text-sm text-muted">
          This is not the hash receipt on <Link className="underline" to="/seal">Integrity receipt</Link>. That page does not hold the file. If this website is gone, the .qvault and vault-keys.json are still the sealed file: keep both. Hedera, if you pay to store a copy, receives ciphertext with the file key cleared. Hedera cannot open it and cannot rewrite it. A quantum computer that breaks today’s elliptic-curve wallets still has to break ML-KEM-768 as well, and the other way around. Lose the secret and nobody, including this desk, can open it. The account that pays the file fee is still a classical Hedera key. Need test QVUSD first? <Link className="underline" to="/swap">Swap HBAR for QVUSD</Link>.
        </p>
      </header>

      <section className="flex flex-col gap-3 border border-ink p-4">
        <h2 className="font-serif text-2xl">1. Key</h2>
        <p className="text-sm">One ML-KEM-768 key and one X25519 key open the file. ML-DSA-65 and SLH-DSA sign it. All four secrets stay in this tab and in the downloaded vault-keys.json.</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="border border-ink bg-ink px-4 py-2 font-mono text-sm text-paper" onClick={cutKeys} data-testid="vault-keygen">
            Cut a new key
          </button>
          <label className="border border-ink px-4 py-2 font-mono text-sm">
            Load vault-keys.json
            <input type="file" accept="application/json,.json" className="sr-only" onChange={(e) => void loadKeys(e.target.files)} />
          </label>
        </div>
        {keys ? <p className="font-mono text-xs">Recipient {keys.kemPublicKey.slice(0, 24)}… · signer {keys.dsaPublicKey.slice(0, 24)}…</p> : <p className="font-mono text-xs text-muted">No key in this tab.</p>}
      </section>

      <section className="flex flex-col gap-3 border border-ink p-4">
        <h2 className="font-serif text-2xl">2. Seal the file</h2>
        <input key={fileKey} type="file" data-testid="vault-file" onChange={(e) => void pick(e.target.files)} className="font-mono text-sm" />
        {file ? (
          <p className="font-mono text-xs">
            {file.name} · {file.bytes.length.toLocaleString()} bytes
            {file.bytes.length > VAULT_LEDGER_MAX ? ` · over ${VAULT_LEDGER_MAX} bytes, so the Hedera copy is refused and the .qvault is the sealed file` : " · small enough for a Hedera file copy"}
          </p>
        ) : (
          <p className="text-sm text-muted">Any file up to {VAULT_MAX_PLAIN.toLocaleString()} bytes. A short contract, a note, a small PDF.</p>
        )}
        <div className="flex flex-wrap gap-2">
          <button type="button" className="self-start border border-ink bg-ink px-4 py-2 font-mono text-sm text-paper disabled:opacity-40" disabled={!keys || !file || busy} onClick={() => void sealHere()} data-testid="vault-seal">
            {busy ? "Sealing… the hash-based signature can take a few seconds" : "Seal and download .qvault"}
          </button>
          <button type="button" className="border border-ink px-4 py-2 font-mono text-sm" onClick={sealAnother}>
            Seal another file
          </button>
        </div>
        {pack ? <p className="font-mono text-xs">Package hash {String(packSha384(pack)).slice(0, 24)}… · plaintext hash {String(pack.plainSha384).slice(0, 24)}…</p> : null}
      </section>

      <section className="flex flex-col gap-3 border border-ink p-4">
        <h2 className="font-serif text-2xl">3. Put the ciphertext on Hedera</h2>
        <p className="text-sm">
          Optional. Pays 1 HBAR from your wallet to {OPERATOR_ID}, then the desk writes the ciphertext to a file and clears the file key. Cap {VAULT_LEDGER_MAX.toLocaleString()} bytes. The .qvault from step 2 is already the sealed file if you skip this.
        </p>
        <WalletBar w={w} />
        <button type="button" className="self-start border border-ink px-4 py-2 font-mono text-sm disabled:opacity-40" disabled={!pack || !w.ready || busy || Number(pack?.plainBytes ?? 0) > VAULT_LEDGER_MAX} onClick={() => void storeOnLedger()} data-testid="vault-store">
          Pay 1 HBAR and store
        </button>
        {stored?.fileId ? (
          <p className="font-mono text-xs" data-testid="vault-stored">
            File{" "}
            <a className="underline" href={`https://hashscan.io/testnet/file/${stored.fileId}`} target="_blank" rel="noreferrer">
              {stored.fileId}
            </a>
            {stored.sequence ? (
              <>
                {" "}
                · topic{" "}
                <a className="underline" href={`${MIRROR}/topics/${TOPIC_ID}/messages/${stored.sequence}`} target="_blank" rel="noreferrer">
                  #{stored.sequence}
                </a>
              </>
            ) : null}
            {stored.frozen ? " · file key cleared" : " · file key not cleared"}
          </p>
        ) : null}
      </section>

      <section className="flex flex-col gap-3 border border-ink p-4">
        <h2 className="font-serif text-2xl">4. Open</h2>
        <p className="text-sm">Use the secret from step 1. A wrong key fails the AES check. The server cannot open it.</p>
        <label className="font-mono text-sm">
          Open a .qvault
          <input type="file" accept=".qvault,application/json,.json" className="mt-1 block" onChange={(e) => void openDownload(e.target.files)} />
        </label>
        <form
          className="flex flex-wrap gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            void openFromLedger(String(data.get("file") ?? ""));
          }}
        >
          <input name="file" placeholder="0.0. file id" className="border border-ink px-2 py-2 font-mono text-sm" />
          <button type="submit" className="border border-ink px-4 py-2 font-mono text-sm" disabled={busy}>
            Open from Hedera
          </button>
        </form>
        {opened ? (
          <div className="flex flex-col gap-2" data-testid="vault-opened">
            <p className="text-sm">
              Opened {opened.name} · {opened.bytes.length.toLocaleString()} bytes · SHA-384 matches the package.
            </p>
            <button
              type="button"
              className="self-start border border-ink bg-ink px-4 py-2 font-mono text-sm text-paper"
              onClick={() => downloadBlob(opened.name, new Blob([opened.bytes], { type: opened.mime }))}
            >
              Download the original file
            </button>
          </div>
        ) : null}
      </section>

      {note ? <p className="font-mono text-xs" data-testid="vault-note">{note}</p> : null}
      {error ? (
        <p className="text-sm text-red-700" data-testid="vault-error">
          {error}
        </p>
      ) : null}
    </main>
  );
}
