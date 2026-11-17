import { RailAnchor } from "@/components/qvitrn/rail-anchor";
import { MidnightProduct } from "@/components/qvitrn/midnight-product";
import { useSeat } from "@/components/qvitrn/seat-bar";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useUserWallet, WalletBar } from "@/components/qvitrn/quick-run";
import { OPERATOR_ID, TOPIC_ID } from "@/lib/qvitrn/constants";
import { OPERATOR_EVM, signPayment, walletProvider } from "@/lib/qvitrn/wallet";
import {
  HEDERA_FILE_MAX,
  VAULT_DESK_COPY_MAX,
  VAULT_CHUNK_BYTES,
  VAULT_MAX_PLAIN,
  bytesToB64,
  generateVaultKeys,
  openVault,
  packBytes,
  packSha384,
  predicateCanonical,
  predicateFile,
  sealVault,
  sha384Hex,
  signPredicate,
  vaultStoreMessage,
} from "@/lib/qvitrn/vault-core.mjs";
import { ProductStrip } from "@/components/qvitrn/product-strip";
import { LatticeNote } from "@/components/vault/lattice-note";
import { ModelPanel } from "@/components/models/model-panel";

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

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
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

const VAULT_SLOT = "qvitrn.vault.browser.v1";

type PendingPay = { hash: string; paySignature: string; payer: string; packSha: string; at: number };

type SavedVault = { keys?: Keys; pack?: Record<string, unknown>; pay?: PendingPay };

function readSaved(): SavedVault {
  try {
    const parsed = JSON.parse(localStorage.getItem(VAULT_SLOT) || "{}") as SavedVault;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeSaved(next: SavedVault) {
  try {
    localStorage.setItem(VAULT_SLOT, JSON.stringify(next));
    return true;
  } catch {
    try {
      localStorage.setItem(VAULT_SLOT, JSON.stringify({ keys: next.keys, pay: next.pay }));
    } catch {
      // This browser refused the copy. The download link is the copy that matters.
    }
    return false;
  }
}

function VaultPage() {
  const seat = useSeat();
  const w = useUserWallet();
  const [keys, setKeys] = useState<Keys | null>(null);
  const [file, setFile] = useState<{ name: string; mime: string; bytes: Uint8Array } | null>(null);
  const [pack, setPack] = useState<Record<string, unknown> | null>(null);
  const [stored, setStored] = useState<{ fileId?: string; sequence?: string; tx?: string; frozen?: boolean; packSha384?: string; payHash?: string } | null>(null);
  const [predicate, setPredicate] = useState<{ sequence?: string; tx?: string; topic?: string; file?: Record<string, string> } | null>(null);
  const [opened, setOpened] = useState<{ name: string; mime: string; bytes: Uint8Array; plainSha384: string } | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [fileKey, setFileKey] = useState(0);
  const [pending, setPending] = useState<PendingPay | null>(null);
  const [keyUrl, setKeyUrl] = useState("");
  const [qvaultUrl, setQvaultUrl] = useState("");
  const [qvaultName, setQvaultName] = useState("file.qvault");

  useEffect(() => {
    const saved = readSaved();
    if (saved.keys?.kemSecretKey && saved.keys.dsaSecretKey) {
      setKeys(saved.keys);
      setKeyUrl(URL.createObjectURL(new Blob([JSON.stringify(saved.keys, null, 2)], { type: "application/json" })));
    }
    if (saved.pack && typeof saved.pack === "object") {
      setPack(saved.pack);
      const base = String(saved.pack.name ?? "file").replace(/\.[^.]+$/, "") || "file";
      setQvaultName(`${base}.qvault`);
      setQvaultUrl(URL.createObjectURL(new Blob([JSON.stringify(saved.pack)], { type: "application/json" })));
    }
    if (saved.pay?.hash && saved.pay.paySignature) setPending(saved.pay);
  }, []);

  function rememberKeys(next: Keys) {
    const blob = new Blob([JSON.stringify(next, null, 2)], { type: "application/json" });
    setKeyUrl((old) => {
      if (old) URL.revokeObjectURL(old);
      return URL.createObjectURL(blob);
    });
    downloadBlob("vault-keys.json", blob);
    writeSaved({ ...readSaved(), keys: next });
  }

  function rememberPack(next: Record<string, unknown>, name: string) {
    const blob = new Blob([JSON.stringify(next)], { type: "application/json" });
    setQvaultName(name);
    setQvaultUrl((old) => {
      if (old) URL.revokeObjectURL(old);
      return URL.createObjectURL(blob);
    });
    downloadBlob(name, blob);
    const saved = writeSaved({ ...readSaved(), pack: next });
    return saved;
  }

  function cutKeys() {
    const next = generateVaultKeys();
    setKeys(next);
    setError("");
    rememberKeys(next);
    setNote("Keys cut in this browser. Save vault-keys.json from the link if the automatic download was blocked. The secret is not uploaded. Forget secrets removes the browser copy.");
  }

  async function loadKeys(list: FileList | null) {
    const item = list?.[0];
    if (!item) return;
    try {
      const parsed = JSON.parse(await item.text()) as Keys;
      if (!parsed.kemSecretKey || !parsed.dsaSecretKey) throw new Error("That file has no vault secret.");
      setKeys(parsed);
      setError("");
      rememberKeys(parsed);
      setNote("Keys loaded. A copy stays in this browser until you forget it. It is not uploaded.");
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
      const kept = rememberPack(next, `${base}.qvault`);
      setNote(
        kept
          ? `Sealed ${file.bytes.length} bytes. If the download did not start, use Save ${base}.qvault. The ciphertext is in that file and in this browser. Open needs the same vault-keys.json. This server never saw the plaintext.`
          : `Sealed ${file.bytes.length} bytes. This package is too large for the browser copy. Use Save ${base}.qvault now. The server never saw the plaintext.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function writePaid(pay: PendingPay, mode: "fresh" | "again") {
    if (!pack) return;
    const raw = packBytes(pack) as Uint8Array;
    if (raw.length > VAULT_DESK_COPY_MAX) {
      setError(`This sealed package is ${raw.length.toLocaleString()} bytes. The desk-paid Hedera copy takes up to ${VAULT_DESK_COPY_MAX.toLocaleString()} bytes. The .qvault is the sealed file. Nothing was sent.`);
      return;
    }
    const sha = packSha384(pack);
    if (pay.packSha !== sha) throw new Error("This payment was signed for a different package. Sign again for this file. Do not pay a second HBAR.");
    setBusy(true);
    setError("");
    let fileId = "";
    try {
      async function post(payload: Record<string, unknown>) {
        let allowFallback = mode === "again";
        const windowSec = mode === "again" ? 72 * 3600 : 1800;
        for (let attempt = 1; attempt <= 8; attempt += 1) {
          const res = await fetch("/api/vault", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              payer: pay.payer,
              payHash: pay.hash,
              paySignature: pay.paySignature,
              packSha: sha,
              allowFallback,
              windowSec,
              notBefore: mode === "fresh" ? pay.at - 180 : 0,
              ...payload,
            }),
          });
          const body = (await res.json()) as {
            ok?: boolean;
            retry?: boolean;
            detail?: string;
            file?: string;
            fileId?: string;
            sequence?: string;
            tx?: string;
            frozen?: boolean;
            packSha384?: string;
          };
          if (body.ok) return body;
          if (body.file && /already stored/i.test(body.detail || "")) {
            return { ok: true, fileId: body.file, frozen: true, sequence: "", tx: "", packSha384: sha };
          }
          if (body.retry && attempt < 8) {
            setNote(`Payment ${pay.hash.slice(0, 10)}… is not on the mirror yet. Check ${attempt} of 8. Do not pay again.`);
            if (attempt >= 3) allowFallback = true;
            await sleep(4000);
            continue;
          }
          throw new Error(body.detail || "The desk did not store the package.");
        }
        throw new Error("The mirror did not list this payment. Do not pay again. Use Store without paying.");
      }
      const started = (await post({ op: "begin", bytes: raw.length })) as { fileId?: string; size?: number; payTx?: string };
      fileId = started.fileId ?? "";
      if (!fileId) throw new Error("No file id came back.");
      // Later steps name the payment by the id the desk claimed, so a second payment from the same account is not picked up.
      const claimed = started.payTx ? { payHash: started.payTx } : {};
      const resumeAt = Math.max(0, Math.min(raw.length, Number(started.size ?? 0) || 0));
      for (let offset = resumeAt; offset < raw.length; offset += VAULT_CHUNK_BYTES) {
        const slice = raw.subarray(offset, Math.min(offset + VAULT_CHUNK_BYTES, raw.length));
        setNote(`Writing ciphertext ${offset.toLocaleString()} / ${raw.length.toLocaleString()} bytes to Hedera.`);
        await post({ op: "append", fileId, offset, chunkB64: bytesToB64(slice), ...claimed });
      }
      const done = await post({ op: "finish", fileId, ...claimed });
      setStored({ ...done, payHash: pay.hash });
      writeSaved({ ...readSaved(), pay: undefined });
      setPending(null);
      setNote(done.frozen ? `Ciphertext is on Hedera file ${done.fileId} and the file key was removed. This desk cannot open it.` : `Ciphertext is on Hedera file ${done.fileId}. The key clear did not succeed, so do not treat the file as frozen.`);
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      setError(fileId ? `${detail} Incomplete ciphertext may sit on file ${fileId}. That 1 HBAR is not marked used until the last step finishes. Do not pay again.` : `${detail} Do not pay again if 1 HBAR already left the account.`);
    } finally {
      setBusy(false);
    }
  }

  async function storeOnLedger() {
    if (!pack || !w.status?.accountId) return;
    const raw = packBytes(pack) as Uint8Array;
    if (raw.length > VAULT_DESK_COPY_MAX) {
      setError(`This sealed package is ${raw.length.toLocaleString()} bytes. The desk pays about 6.5 HBAR of network fees per 4,096 bytes, so the 1 HBAR copy takes up to ${VAULT_DESK_COPY_MAX.toLocaleString()} bytes. The .qvault you downloaded is the sealed file. Nothing was sent.`);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const gateRes = await fetch(`/api/vault?copy=${raw.length}`, { cache: "no-store" });
      const gate = (await gateRes.json().catch(() => ({}))) as { open?: boolean; detail?: string };
      if (!gate.open) throw new Error(`${gate.detail || "The desk did not confirm it can pay for this copy."} Nothing was sent.`);
      const sha = packSha384(pack);
      const provider = await walletProvider();
      if (!provider?.request) throw new Error("Connect MetaMask or the browser wallet. This page will not take a private key.");
      const from = w.evm;
      const hash = await provider.request({
        method: "eth_sendTransaction",
        params: [{ from, to: OPERATOR_EVM, value: "0xde0b6b3a7640000" }],
      });
      if (typeof hash !== "string" || !hash.startsWith("0x")) throw new Error("The wallet did not return a transaction hash.");
      const paySignature = await signPayment(vaultStoreMessage(sha));
      if (!paySignature) throw new Error("1 HBAR may already have moved, and the wallet did not sign the package hash. Do not pay again. Use Store without paying once the wallet will sign.");
      const pay: PendingPay = { hash, paySignature, payer: w.status.accountId, packSha: sha, at: Math.floor(Date.now() / 1000) };
      setPending(pay);
      writeSaved({ ...readSaved(), pay });
      setNote(`1 HBAR sent as ${hash}. Waiting for the mirror. This page will not send another HBAR.`);
      await writePaid(pay, "fresh");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  }

  async function storeWithoutPaying(pasted: string) {
    if (!pack || !w.status?.accountId) return;
    const sha = packSha384(pack);
    setBusy(true);
    setError("");
    try {
      const paySignature = await signPayment(vaultStoreMessage(sha));
      if (!paySignature) throw new Error("The wallet did not sign the package hash. Nothing was sent.");
      const hash = pasted.trim() || pending?.hash || "account";
      const pay: PendingPay = { hash, paySignature, payer: w.status.accountId, packSha: sha, at: pending?.at ?? Math.floor(Date.now() / 1000) - 3600 };
      setPending(pay);
      writeSaved({ ...readSaved(), pay });
      await writePaid(pay, "again");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  }

  async function publishPredicate(label: string) {
    if (!pack || !keys?.dsaSecretKey || !keys.slhSecretKey || !w.status?.accountId) return;
    setBusy(true);
    setError("");
    try {
      const canonical = predicateCanonical({
        packSha384: String(packSha384(pack)),
        plainSha384: String(pack.plainSha384 ?? ""),
        label,
      });
      const signed = signPredicate(canonical, keys.dsaSecretKey, keys.slhSecretKey);
      const accountSignature = await signPayment(canonical);
      if (!accountSignature) throw new Error("The wallet did not sign the statement. Nothing was sent.");
      const res = await fetch("/api/vault", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          op: "predicate",
          payer: w.status.accountId,
          label,
          packSha384: String(packSha384(pack)),
          plainSha384: String(pack.plainSha384 ?? ""),
          signerPk: keys.dsaPublicKey,
          signature: signed.signature,
          slhPk: keys.slhPublicKey,
          slhSignature: signed.slhSignature,
          accountSignature,
        }),
      });
      const body = (await res.json()) as { ok?: boolean; detail?: string; sequence?: string; tx?: string; topic?: string };
      if (!body.ok) throw new Error(body.detail || "The statement was not anchored.");
      const file = predicateFile({
        label,
        signature: signed.signature,
        slhSignature: signed.slhSignature,
        topic: body.topic,
        sequence: body.sequence,
        tx: body.tx,
      });
      setPredicate({ sequence: body.sequence, tx: body.tx, topic: body.topic, file });
      setNote("The topic has the hashes. Download the .qpredicate file. Without it, a reader of the topic cannot check the signatures. The .qvault signatures are a different statement.");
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

  function forgetBrowserCopy() {
    localStorage.removeItem(VAULT_SLOT);
    setKeys(null);
    setPack(null);
    setPending(null);
    setStored(null);
    setOpened(null);
    if (keyUrl) URL.revokeObjectURL(keyUrl);
    if (qvaultUrl) URL.revokeObjectURL(qvaultUrl);
    setKeyUrl("");
    setQvaultUrl("");
    setNote("Browser copy removed. A vault-keys.json you already downloaded still opens the .qvault. The server never had the secret.");
  }

  function sealAnother() {
    setFile(null);
    setPack(null);
    setOpened(null);
    setStored(null);
    setError("");
    setFileKey((n) => n + 1);
    if (qvaultUrl) URL.revokeObjectURL(qvaultUrl);
    setQvaultUrl("");
    writeSaved({ ...readSaved(), pack: undefined });
    setNote("Cleared the package in this page. The key stays until you forget it. Disconnect the wallet above if you want a different account.");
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

  return seat.chain === "midnight" ? <MidnightProduct kind="vault" /> : (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-4 py-8" data-page="vault">
      <RailAnchor kind="vault" label="vault" />
      <header>
        <p className="font-mono text-xs tracking-widest text-muted uppercase">q-vitrn/vault@2 · chain is the bar above</p>
        <h1 className="mt-1 font-serif text-4xl">Lock the file itself. Get the exact same bytes back whenever you need them.</h1>
        <p className="mt-3 text-lg leading-relaxed">
          Your file is encrypted in this browser with AES-256-GCM, its key wrapped by ML-KEM-768 and X25519 together, and the package signed by ML-DSA-65 and SLH-DSA. Without your key file, nobody opens it: not the host, not the ledger, not us.
        </p>
        <p role="note" data-notice="testnet-browser-storage" className="mt-3 rounded-md border-2 border-ink px-3 py-2 text-sm">
          <strong>Testnet only: keys are kept in this browser's storage.</strong> The vault keys, including the secret halves, and the last package are saved in this browser's local storage so a reload does not lose them. Anyone with access to this browser profile can read them. Use test files only, download vault-keys.json, and press "Forget secrets in this browser" when you are done.
        </p>
        <p className="mt-2 text-sm text-muted">
          Full-file hybrid seal, free to seal and open locally. The ciphertext stays in the .qvault you download, and the offline opener works with no website.{" "}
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
      <ModelPanel where="vault" />

      <LatticeNote />

      <section className="flex flex-col gap-3 border border-ink p-4">
        <h2 className="font-serif text-2xl">1. Key</h2>
        <p className="text-sm">One ML-KEM-768 key and one X25519 key open the file. ML-DSA-65 and SLH-DSA sign it. The secret stays in this browser until you forget it, and in the vault-keys.json you save. It is not uploaded.</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="border border-ink bg-ink px-4 py-2 font-mono text-sm text-paper" onClick={cutKeys} data-testid="vault-keygen">
            Cut a new key
          </button>
          <label className="border border-ink px-4 py-2 font-mono text-sm">
            Load vault-keys.json
            <input type="file" accept="application/json,.json" className="sr-only" onChange={(e) => void loadKeys(e.target.files)} />
          </label>
          <button type="button" className="border border-ink px-4 py-2 font-mono text-sm" onClick={forgetBrowserCopy} data-testid="vault-forget">
            Forget secrets in this browser
          </button>
        </div>
        {keys ? (
          <div className="font-mono text-xs" data-testid="vault-fingerprint">
            <p>Public fingerprint {publicFingerprint(keys).slice(0, 24)}…</p>
            <p className="mt-1 text-muted">SHA-384 of the four public keys only. It is safe to write down. It is not the secret. Leaving this page does not delete the browser copy.</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" className="border border-ink px-3 py-2" onClick={() => downloadKeys(keys)} data-testid="vault-key-export">
                Download vault-keys.json again
              </button>
              {keyUrl ? (
                <a className="border border-ink px-3 py-2" href={keyUrl} download="vault-keys.json" data-testid="vault-key-link">
                  Save vault-keys.json
                </a>
              ) : null}
            </div>
          </div>
        ) : (
          <p className="font-mono text-xs text-muted">No key in this browser.</p>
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
          {qvaultUrl ? (
            <a className="border border-ink bg-ink px-4 py-2 font-mono text-sm text-paper" href={qvaultUrl} download={qvaultName} data-testid="vault-qvault-link">
              Save {qvaultName}
            </a>
          ) : null}
        </div>
        {pack ? (
          <table className="text-sm" data-testid="vault-invoice">
            <tbody>
              <tr>
                <td className="pr-4 font-mono text-xs">File</td>
                <td>{file?.name || String(pack.name ?? "")}</td>
              </tr>
              <tr>
                <td className="pr-4 font-mono text-xs">Plain</td>
                <td>{Number(file?.bytes.length ?? pack.plainBytes ?? 0).toLocaleString()} bytes</td>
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
                <td>{packBytes(pack).length <= VAULT_DESK_COPY_MAX ? "1 HBAR, if you pay in step 3" : `over the ${VAULT_DESK_COPY_MAX.toLocaleString()}-byte desk copy cap`}</td>
              </tr>
            </tbody>
          </table>
        ) : null}
        {pack ? <p className="font-mono text-xs">Package hash {String(packSha384(pack)).slice(0, 24)}… · plaintext hash {String(pack.plainSha384).slice(0, 24)}…</p> : null}
      </section>

      <section className="flex flex-col gap-3 border border-ink p-4">
        <h2 className="font-serif text-2xl">3. Put the ciphertext on Hedera</h2>
        <p className="text-sm">
          Optional public copy of the ciphertext, not of the file. Your account sends 1 HBAR to {OPERATOR_ID}, and the network fee is extra, so the account needs about 1.2 HBAR. The desk writes the sealed package in 4,096-byte pieces and clears the file key. The mirror lists this as an Ethereum transaction whose sender is the JSON-RPC relay. This page matches the 1 HBAR that left your account, then waits if the mirror is behind. It does not send a second HBAR while it waits. Each 4,096-byte piece costs the desk about 6.5 HBAR in testnet fees, so a package over {VAULT_DESK_COPY_MAX.toLocaleString()} bytes is refused here, one payment opens one file, the desk opens a few paid copies a day, and the copy pauses while the operator is near its reserve. The page checks that before it asks for HBAR. Keep the .qvault. Set up on Start sends 0.5 HBAR, which is not enough for this copy. A paid example is file 0.0.11396236 and topic {TOPIC_ID} sequence 899. The public mirror route /api/v1/files/0.0.11396236 returns 404. That route does not serve file bytes. The file id is the entity on the FILECREATE transaction, and sequence 899 names the package hash. Reading the bytes is a FileContentsQuery.
        </p>
        <WalletBar w={w} />
        {w.status && w.status.hbar > 0 && w.status.hbar < 1.2 ? (
          <p className="text-sm" data-testid="vault-short">
            This account has {w.status.hbar.toFixed(2)} HBAR. Pay 1 HBAR and store needs about 1.2 HBAR so the fee can clear. Nothing will be sent. The .qvault above is already the sealed file. Set up sends 0.5 HBAR. That amount is on the faucet contract and was not raised: two of three guardians must call setAmounts, and the contract ceiling is 2 HBAR. Add testnet HBAR to this account yourself if you want the copy. This page will not pay it for you.
          </p>
        ) : null}
        <button type="button" className="self-start border border-ink px-4 py-2 font-mono text-sm disabled:opacity-40" disabled={!pack || !w.status?.accountId || busy || (w.status?.hbar ?? 0) < 1.2} onClick={() => void storeOnLedger()} data-testid="vault-store">
          Pay 1 HBAR and store
        </button>
        <form
          className="flex flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            void storeWithoutPaying(String(data.get("pay") ?? ""));
          }}
        >
          <label className="font-mono text-xs" htmlFor="vault-pay-hash">
            Already paid? Paste the 0x hash or the HashScan id. Leave this blank to use the latest unused 1 HBAR from this account to the operator in the last 72 hours.
          </label>
          <div className="flex flex-wrap gap-2">
            <input id="vault-pay-hash" name="pay" placeholder="0x… or 0.0.x@seconds.nanos" className="min-w-64 flex-1 border border-ink px-2 py-2 font-mono text-sm" data-testid="vault-pay-hash" />
            <button type="submit" className="border border-ink px-4 py-2 font-mono text-sm disabled:opacity-40" disabled={!pack || !w.status?.accountId || busy} data-testid="vault-store-resume">
              Store without paying
            </button>
          </div>
        </form>
        {pending ? (
          <p className="font-mono text-xs" data-testid="vault-pending">
            Payment saved in this browser:{" "}
            {pending.hash.startsWith("0x") ? (
              <a className="underline" href={`https://hashscan.io/testnet/transaction/${pending.hash}`} target="_blank" rel="noreferrer">
                {pending.hash}
              </a>
            ) : (
              pending.hash
            )}
            . Store without paying uses it. Pay 1 HBAR sends a new one.
          </p>
        ) : null}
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
            {stored.payHash ? (
              <>
                {" "}
                · payment{" "}
                <a className="underline" href={`https://hashscan.io/testnet/transaction/${stored.payHash}`} target="_blank" rel="noreferrer">
                  {stored.payHash.slice(0, 14)}…
                </a>
              </>
            ) : null}
            {stored.tx ? (
              <>
                {" "}
                · anchor{" "}
                <a className="underline" href={`https://hashscan.io/testnet/transaction/${stored.tx}`} target="_blank" rel="noreferrer">
                  {stored.tx}
                </a>
              </>
            ) : null}
          </p>
        ) : null}
        {stored?.fileId ? (
          <button
            type="button"
            className="self-start border border-ink px-4 py-2 font-mono text-sm"
            data-testid="vault-receipt"
            onClick={() =>
              downloadBlob(
                `vault-receipt-${stored.fileId}.json`,
                new Blob(
                  [
                    JSON.stringify(
                      {
                        v: "q-vitrn/vault-receipt@1",
                        network: "hedera-testnet",
                        fileId: stored.fileId,
                        keyCleared: Boolean(stored.frozen),
                        frozen: Boolean(stored.frozen),
                        packSha384: stored.packSha384 ?? "",
                        payHash: stored.payHash ?? "",
                        anchorTx: stored.tx ?? "",
                        topic: TOPIC_ID,
                        sequence: stored.sequence ?? "",
                        retrieval: "FileContentsQuery",
                        mirrorFileRoute: 404,
                        not: "Not a fiat invoice. Not a tax document. The payment is testnet HBAR. The public mirror /api/v1/files route returns 404 and does not serve these bytes.",
                      },
                      null,
                      2,
                    ),
                  ],
                  { type: "application/json" },
                ),
              )
            }
          >
            Download the receipt
          </button>
        ) : null}
      </section>

      <section className="flex flex-col gap-3 border border-ink p-4">
        <h2 className="font-serif text-2xl">Optional public statement</h2>
        <p className="text-sm">
          This is not homomorphic encryption and not a zero-knowledge proof. A classical SNARK is not post-quantum, and a proof that opens AES-256-GCM plus ML-KEM is not built here. Fully homomorphic schemes that put an evaluation key on a public ledger can become a decryption path. This option keeps the secret off the chain. The browser signs the statement with ML-DSA-65 and SLH-DSA. The desk checks both signatures, then the topic stores only the hashes. The signature bytes do not fit in one 1,024-byte topic message, and they are not the signatures already inside the .qvault. Those sign the sealed package. Changing the package to hold these bytes would change the package hash the topic just recorded. Download the .qpredicate file and re-check it with no website:{" "}
          <a className="underline" href="/tools/check-predicate.mjs">check-predicate.mjs</a>
          {" "}against{" "}
          <a className="underline" href="/tools/check-predicate.sha384">check-predicate.sha384</a>.
        </p>
        <form
          className="flex flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            void publishPredicate(String(data.get("label") ?? ""));
          }}
        >
          <input name="label" placeholder="Exhibit A, not the document" className="border border-ink px-2 py-2 font-mono text-sm" data-testid="vault-predicate-label" />
          <button type="submit" className="self-start border border-ink px-4 py-2 font-mono text-sm disabled:opacity-40" disabled={!pack || !keys || !w.status?.accountId || busy} data-testid="vault-predicate">
            Anchor the statement
          </button>
        </form>
        {predicate?.sequence ? (
          <div className="flex flex-col gap-2">
            <p className="font-mono text-xs" data-testid="vault-predicate-result">
              Topic{" "}
              <a className="underline" href={`${MIRROR}/topics/${predicate.topic || TOPIC_ID}/messages/${predicate.sequence}`}>
                #{predicate.sequence}
              </a>
              {predicate.tx ? (
                <>
                  {" "}
                  · <a className="underline" href={`https://hashscan.io/testnet/transaction/${predicate.tx}`}>{predicate.tx}</a>
                </>
              ) : null}
            </p>
            {predicate.file ? (
              <button
                type="button"
                className="self-start border border-ink px-4 py-2 font-mono text-sm"
                data-testid="vault-predicate-file"
                onClick={() =>
                  downloadBlob(
                    "statement.qpredicate.json",
                    new Blob([JSON.stringify(predicate.file, null, 2)], { type: "application/json" }),
                  )
                }
              >
                Download .qpredicate
              </button>
            ) : null}
          </div>
        ) : null}
      </section>

      <section className="flex flex-col gap-3 border border-ink p-4">
        <h2 className="font-serif text-2xl">4. Open</h2>
        <p className="text-sm">
          Use the secret from step 1. A wrong key fails the AES check. The server cannot open it. With no website, download{" "}
          <a className="underline" href="/tools/open-vault.mjs">open-vault.mjs</a>
          {" "}and check it against{" "}
          <a className="underline" href="/tools/open-vault.sha384">open-vault.sha384</a>
          . Then <span className="font-mono text-xs">node open-vault.mjs file.qvault vault-keys.json</span>. The checksum file is signed by the testnet operator 0.0.10015230: <a className="underline" href="/tools/open-vault.sig">open-vault.sig</a>. That is not an independent release key, and there is no signed binary. The tool list is <a className="underline" href="/tools/RELEASE.json">RELEASE.json</a>. What was checked is <a className="underline" href="/tools/STATUS.md">STATUS.md</a>.
        </p>
        {pack && keys ? (
          <button type="button" className="self-start border border-ink px-4 py-2 font-mono text-sm" disabled={busy} data-testid="vault-open-here" onClick={() => void openPack(pack).catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)))}>
            Open the package in this browser
          </button>
        ) : null}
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
              onClick={() => downloadBlob(opened.name, new Blob([opened.bytes as Uint8Array<ArrayBuffer>], { type: opened.mime }))}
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
