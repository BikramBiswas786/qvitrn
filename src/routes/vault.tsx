import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { useUserWallet, WalletBar } from "@/components/qvitrn/quick-run";
import { OPERATOR_ID, TOPIC_ID } from "@/lib/qvitrn/constants";
import { OPERATOR_EVM, signPayment, walletProvider } from "@/lib/qvitrn/wallet";
import {
  HEDERA_FILE_MAX,
  VAULT_CHUNK_BYTES,
  VAULT_MAX_PLAIN,
  bytesToB64,
  generateVaultKeys,
  openVault,
  packBytes,
  packSha384,
  sealVault,
  sha384Hex,
  vaultStoreMessage,
} from "@/lib/qvitrn/vault-core.mjs";
import { ProductStrip } from "@/components/qvitrn/product-strip";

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

function publicFingerprint(keys: Keys): string {
  const pub = [keys.kemPublicKey, keys.xPublicKey ?? "", keys.dsaPublicKey, keys.slhPublicKey ?? ""].join("\n");
  return sha384Hex(new TextEncoder().encode(pub));
}

function downloadKeys(keys: Keys) {
  downloadBlob("vault-keys.json", new Blob([JSON.stringify(keys, null, 2)], { type: "application/json" }));
}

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
    downloadKeys(next);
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
    const raw = packBytes(pack) as Uint8Array;
    if (raw.length > HEDERA_FILE_MAX) {
      setError(`This sealed package is ${raw.length.toLocaleString()} bytes. A Hedera file stops at ${HEDERA_FILE_MAX.toLocaleString()} bytes, which is the network limit. The .qvault you downloaded is the sealed file. Nothing was sent.`);
      return;
    }
    setBusy(true);
    setError("");
    let fileId = "";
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
      const payer = w.status.accountId;
      async function post(payload: Record<string, unknown>) {
        const res = await fetch("/api/vault", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ payer, payHash: hash, paySignature, packSha: sha, ...payload }),
        });
        const body = (await res.json()) as { ok?: boolean; detail?: string; fileId?: string; size?: number; sequence?: string; tx?: string; frozen?: boolean; packSha384?: string };
        if (!body.ok) throw new Error(body.detail || "The desk did not store the package.");
        return body;
      }
      const started = await post({ op: "begin" });
      fileId = started.fileId ?? "";
      if (!fileId) throw new Error("No file id came back.");
      for (let offset = 0; offset < raw.length; offset += VAULT_CHUNK_BYTES) {
        const slice = raw.subarray(offset, Math.min(offset + VAULT_CHUNK_BYTES, raw.length));
        setNote(`Writing ciphertext ${offset.toLocaleString()} / ${raw.length.toLocaleString()} bytes to Hedera.`);
        await post({ op: "append", fileId, offset, chunkB64: bytesToB64(slice) });
      }
      const done = await post({ op: "finish", fileId });
      setStored(done);
      setNote(done.frozen ? "Ciphertext is on a Hedera file and the file key was removed. This desk cannot overwrite it or open it." : "Ciphertext is on a Hedera file. The key clear did not succeed, so do not treat the file as frozen.");
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      setError(fileId ? `${detail} Incomplete ciphertext may sit on file ${fileId}. That 1 HBAR is not marked used until the last step finishes.` : detail);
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
        <p className="font-mono text-xs tracking-widest text-muted uppercase">q-vitrn/vault@2 · Hedera testnet</p>
        <h1 className="mt-1 font-serif text-4xl">Vault</h1>
        <p className="mt-2 text-sm text-muted">
          Full-file hybrid seal. Ciphertext stays in the .qvault you download.{" "}
          <Link to="/products" className="underline">
            All product lines
          </Link>
          .
        </p>
        <ProductStrip
          line="Q-Vault · price"
          price="Local seal and open: 0. Chain copy of the ciphertext: 1 HBAR, and only if the package is at most 1,000,000 bytes."
          settles="There is no subscription and no invoice in dollars. Testnet QVUSD is not used for this page. A mainnet copy would be HBAR from your own account, at the network file fee plus this same 1 HBAR service fee, once that topic exists. It does not exist yet."
          limit="Without vault-keys.json the file does not open, including for us. The Hedera account that pays the 1 HBAR is still a classical key. Set up sends 0.5 HBAR, which cannot pay the chain copy."
          links={[
            { to: "/swap", label: "Get QVUSD" },
            { to: "/seal", label: "Hash receipt instead" },
          ]}
        />
        <p className="mt-2 text-sm">
          The file goes in. AES-256-GCM encrypts every byte in this browser. The AES key is wrapped twice, with ML-KEM-768 and X25519, so breaking only one of them does not open the file. ML-DSA-65 and SLH-DSA-SHA2-128s both sign the package. The download is a <span className="font-mono">.qvault</span> that contains the ciphertext. Open returns the original bytes. The plaintext is never uploaded.
        </p>
        <p className="mt-2 text-sm text-muted">
          A file up to {(VAULT_MAX_PLAIN / (1024 * 1024)).toFixed(0)} MB stays in that .qvault on your computer. Hedera's file cap is 1,048,576 bytes, so the optional on-chain copy is the same ciphertext only when the package is under {HEDERA_FILE_MAX.toLocaleString()} bytes, and the file key is then removed. Hedera and this server never receive the secret, so they cannot open it. If this site is shut down, keep the .qvault and vault-keys.json. <span className="font-mono">node scripts/vault-open.mjs file.qvault vault-keys.json</span> opens them without the site. This is not a claim that every future attack is impossible. Lose the secret and nobody can open the file. The wallet that pays the file fee is still a classical Hedera key. Need test QVUSD first? <Link className="underline" to="/swap">Swap HBAR for QVUSD</Link>.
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
        {keys ? (
          <div className="font-mono text-xs" data-testid="vault-fingerprint">
            <p>Public fingerprint {publicFingerprint(keys).slice(0, 24)}…</p>
            <p className="mt-1 text-muted">SHA-384 of the four public keys only. It is safe to write down. It is not the secret.</p>
            <button type="button" className="mt-2 border border-ink px-3 py-2" onClick={() => downloadKeys(keys)} data-testid="vault-key-export">
              Download vault-keys.json again
            </button>
          </div>
        ) : (
          <p className="font-mono text-xs text-muted">No key in this tab.</p>
        )}
      </section>

      <section className="flex flex-col gap-3 border border-ink p-4">
        <h2 className="font-serif text-2xl">2. Seal the file</h2>
        <input key={fileKey} type="file" data-testid="vault-file" onChange={(e) => void pick(e.target.files)} className="font-mono text-sm" />
        {file ? (
          <p className="font-mono text-xs">
            {file.name} · {file.bytes.length.toLocaleString()} bytes
            {file.bytes.length > 700_000 ? " · the .qvault is the sealed file. A package this large does not fit in one Hedera file" : " · the .qvault is the sealed file. A Hedera copy is possible if the package stays under 1,000,000 bytes"}
          </p>
        ) : (
          <p className="text-sm text-muted">Any file up to {(VAULT_MAX_PLAIN / (1024 * 1024)).toFixed(0)} MB. The bytes are encrypted here. A multi-megabyte file is the .qvault. Hedera can hold one ciphertext copy only up to its 1 MB file cap.</p>
        )}
        <div className="flex flex-wrap gap-2">
          <button type="button" className="self-start border border-ink bg-ink px-4 py-2 font-mono text-sm text-paper disabled:opacity-40" disabled={!keys || !file || busy} onClick={() => void sealHere()} data-testid="vault-seal">
            {busy ? "Sealing… the hash-based signature can take a few seconds" : "Seal and download .qvault"}
          </button>
          <button type="button" className="border border-ink px-4 py-2 font-mono text-sm" onClick={sealAnother}>
            Seal another file
          </button>
        </div>
        {pack && file ? (
          <table className="text-sm" data-testid="vault-invoice">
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
                <td>{packBytes(pack).length.toLocaleString()} bytes</td>
              </tr>
              <tr>
                <td className="pr-4 font-mono text-xs">Local seal</td>
                <td>0</td>
              </tr>
              <tr>
                <td className="pr-4 font-mono text-xs">Chain copy</td>
                <td>{packBytes(pack).length <= HEDERA_FILE_MAX ? "1 HBAR, if you pay in step 3" : "does not fit in one Hedera file"}</td>
              </tr>
            </tbody>
          </table>
        ) : null}
        {pack ? <p className="font-mono text-xs">Package hash {String(packSha384(pack)).slice(0, 24)}… · plaintext hash {String(pack.plainSha384).slice(0, 24)}…</p> : null}
      </section>

      <section className="flex flex-col gap-3 border border-ink p-4">
        <h2 className="font-serif text-2xl">3. Put the ciphertext on Hedera</h2>
        <p className="text-sm">
          Optional public copy of the ciphertext, not of the file. Your account sends 1 HBAR to {OPERATOR_ID}. The desk then writes the sealed package in 4,096-byte pieces and clears the file key. A package over {HEDERA_FILE_MAX.toLocaleString()} bytes is refused here; keep the .qvault. Set up on Start sends 0.5 HBAR, which is not enough for this payment. The secret is not in this step. A paid example is file 0.0.11396236 (key cleared) and topic {TOPIC_ID} sequence 899.
        </p>
        <WalletBar w={w} />
        <button type="button" className="self-start border border-ink px-4 py-2 font-mono text-sm disabled:opacity-40" disabled={!pack || !w.status?.accountId || busy} onClick={() => void storeOnLedger()} data-testid="vault-store">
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
