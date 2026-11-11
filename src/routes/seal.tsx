import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { useUserWallet, WalletBar } from "@/components/qvitrn/quick-run";
import { EvidenceLinks } from "@/components/qvitrn/evidence";
import { leafOfFile, sealFiles, type LeafFile, type SealResult } from "@/lib/qvitrn/seal-browser";
import { SEAL_MAX_FILES, SEAL_PRICE_QVUSD } from "@/lib/qvitrn/seal-request";
import { ONBOARD_TOPIC_ID } from "@/lib/qvitrn/onboard-core.mjs";
import { ProductStrip } from "@/components/qvitrn/product-strip";
import { FileVault } from "@/components/qvitrn/file-vault";

export const Route = createFileRoute("/seal")({ component: SealPage });

const MIRROR = "https://testnet.mirrornode.hedera.com/api/v1";

function download(name: string, data: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function SealPage() {
  const w = useUserWallet();
  const [files, setFiles] = useState<LeafFile[]>([]);
  const [hashing, setHashing] = useState("");
  const [step, setStep] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [refund, setRefund] = useState<{ ok: boolean; detail: string; refundSequence?: string; refundCreditTx?: string } | null>(null);
  const [result, setResult] = useState<SealResult | null>(null);

  async function pick(list: FileList | null) {
    if (!list) return;
    setError("");
    setResult(null);
    const out: LeafFile[] = [];
    try {
      for (const f of Array.from(list).slice(0, SEAL_MAX_FILES)) {
        setHashing(`Hashing ${f.name}`);
        out.push(await leafOfFile(f, (d) => setHashing(`Hashing ${f.name}: ${Math.round((d / f.size) * 100)}%`)));
      }
      if (list.length > SEAL_MAX_FILES) setError(`Only the first ${SEAL_MAX_FILES} files are in this batch.`);
      setFiles(out);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setHashing("");
    }
  }

  async function seal() {
    if (!w.status?.accountId || !files.length) return;
    setBusy(true);
    setError("");
    setRefund(null);
    setResult(null);
    try {
      const r = await sealFiles({ evm: w.evm, payer: w.status.accountId, files, onStep: setStep });
      if (r.ok) setResult(r.result);
      else {
        setError(r.error);
        if (r.refund) setRefund(r.refund);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
      setStep("");
      void w.refresh();
    }
  }

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-4 py-8" data-page="seal">
      <header>
        <p className="font-mono text-xs tracking-widest text-muted uppercase">q-vitrn/seal@1 · Hedera testnet</p>
        <h1 className="mt-1 font-serif text-4xl">Seal files</h1>
        <ProductStrip
          line="Integrity receipt · batch"
          price={`${SEAL_PRICE_QVUSD} QVUSD of test credit per batch, up to ${SEAL_MAX_FILES} files. Refunded once if the seal refuses. Check is free.`}
          settles="Only SHA-384 leaves leave this browser. The full ML-DSA-65 signature stays in the witness you can re-read. There is no dollar invoice. Mainnet, when it exists, is HBAR from your account for the network messages plus a published service fee. No mainnet topic exists."
          limit="A hash receipt is not the file. If the original must remain sealed after this site is gone, seal it in the vault as well. The paying account is still ECDSA."
          links={[
            { to: "/vault", label: "Seal the file itself" },
            { to: "/verify", label: "Verify from the mirror" },
            { to: "/products", label: "Products" },
          ]}
        />
        <p className="mt-2 text-sm text-muted">Integrity product: public hash receipt. For full private ciphertext use <Link to="/vault" className="underline">Q-Vault</Link>. See <Link to="/products" className="underline">all products</Link>.</p>
        <p className="mt-2 text-sm">
          This page does not put the file in a lock. It writes a hash of every byte, and the file stays on your computer. There is nothing here to open. If you need the file itself sealed, so you can hand the ciphertext to someone and open it later with a post-quantum key, use the{" "}
          <Link className="underline" to="/vault">
            vault
          </Link>
          .
        </p>
        <p className="mt-2 text-sm">
          One batch, one ML-DSA-65 signature over the Merkle root. Each file's leaf is SHA-384 over the domain, its length and <strong>every byte</strong>; no
          byte range is left out, and an empty file cannot be sealed. Your public key is announced first on the material topic 0.0.11381220; the signature
          chunks and the leaf list (each leaf with its declared length) follow there; one commitment under 1,024 bytes goes on the main topic 0.0.11345042. Anyone can check it later from the mirror alone with <Link className="underline" to="/verify">Verify</Link> or{" "}
          <a className="underline" href="/tools/verify.mjs" download>verify.mjs</a>, without this website. Format: <a className="underline" href="/tools/SEAL-SPEC.md">SEAL-SPEC.md</a>.
        </p>
        <p className="mt-2 text-sm text-muted">
          Files never leave this browser; only their leaves are sent. Price: {SEAL_PRICE_QVUSD} QVUSD of test credit per batch of up to {SEAL_MAX_FILES} files,
          checked before any charge and refunded once if the seal still refuses. The seal is ML-DSA-65; the Hedera account that pays for the
          messages still signs with ECDSA, because Hedera has no post-quantum account key type yet.
        </p>
      </header>

      <section className="flex flex-col gap-3 border border-ink p-4">
        <h2 className="font-serif text-2xl">1. Wallet</h2>
        <WalletBar w={w} />
      </section>

      <section className="flex flex-col gap-3 border border-ink p-4">
        <h2 className="font-serif text-2xl">2. Files</h2>
        <input type="file" multiple data-testid="seal-files" onChange={(e) => void pick(e.target.files)} className="font-mono text-sm" />
        {hashing ? <p className="font-mono text-xs">… {hashing}</p> : null}
        {files.length ? (
          <ul className="flex flex-col gap-0.5 font-mono text-xs" data-testid="seal-leaves">
            {files.map((f, i) => (
              <li key={i}>
                {i}. {f.name} · {f.size.toLocaleString()} bytes · leaf {f.leaf.slice(0, 24)}…
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">Pick 1 to {SEAL_MAX_FILES} files. Each is hashed here, in full.</p>
        )}
      </section>

      <section className="flex flex-col gap-3 border border-ink p-4">
        <h2 className="font-serif text-2xl">3. Seal</h2>
        <button
          type="button"
          className="self-start border border-ink bg-ink px-4 py-2 font-mono text-sm text-paper disabled:opacity-40"
          disabled={!w.ready || !files.length || busy || Boolean(hashing)}
          onClick={() => void seal()}
          data-testid="seal-run"
        >
          {busy ? "Sealing…" : `Seal ${files.length || ""} file${files.length === 1 ? "" : "s"} (${SEAL_PRICE_QVUSD} QVUSD)`}
        </button>
        {!w.ready ? <p className="font-mono text-xs text-muted">Connect and set up the wallet first.</p> : null}
        {step ? <p className="font-mono text-xs">… {step}</p> : null}
        {error ? (
          <p className="text-sm text-red-700" data-testid="seal-error">
            ✗ {error}
          </p>
        ) : null}
        {refund ? (
          <EvidenceLinks
            items={[refund.ok ? { label: "Refunded credit", sequence: refund.refundSequence, topic: ONBOARD_TOPIC_ID, tx: refund.refundCreditTx } : { label: `Refund pending: ${refund.detail}` }]}
          />
        ) : null}
        {result ? (
          <div className="flex flex-col gap-2" data-testid="seal-result" data-seq={result.sequence}>
            <p className="text-sm">✓ {result.detail}</p>
            <EvidenceLinks
              items={[
                { label: "Paid (PQSpendGate)", sequence: result.payment.sequence, topic: ONBOARD_TOPIC_ID, tx: result.payment.spendTx },
                { label: "Commitment", sequence: result.sequence, topic: result.topic, tx: result.transactionId },
              ]}
            />
            <p className="font-mono text-xs">
              Witness on {result.material.topic}:{" "}
              <a className="underline" href={`${MIRROR}/topics/${result.material.topic}/messages?sequencenumber=gte:${result.material.first}&sequencenumber=lte:${result.material.last}&limit=100`} target="_blank" rel="noreferrer">
                #{result.material.first}..#{result.material.last}
              </a>{" "}
              · key announced at #{result.announcement.kfirst}..#{result.announcement.klast}
              {result.announcement.announcedNow ? " (now, before the seal)" : " (earlier)"} ·{" "}
              <a className="underline" href={`${MIRROR}/topics/${result.topic}/messages/${result.sequence}`} target="_blank" rel="noreferrer" data-testid="seal-commit-mirror">
                commitment on the mirror
              </a>
            </p>
            <p className="font-mono text-xs break-all">root {result.root}</p>
            <div className="flex flex-wrap gap-2">
              <Link className="border border-ink px-3 py-1 font-mono text-xs" to="/verify" search={{ seq: result.sequence }} data-testid="seal-verify-link">
                Verify #{result.sequence} from the mirror
              </Link>
              <button type="button" className="border border-ink px-3 py-1 font-mono text-xs" onClick={() => download(`seal-${result.sequence}-proofs.json`, result.proofs)}>
                Download all {result.proofs.length} inclusion proofs
              </button>
            </div>
            <ul className="flex flex-col gap-0.5 font-mono text-xs">
              {result.proofs.map((p, i) => (
                <li key={i}>
                  {files[i]?.name ?? `leaf ${i}`}: leaf {p.index}, {p.length.toLocaleString()} bytes, path {p.path.length} nodes{" "}
                  <button type="button" className="underline" onClick={() => download(`${files[i]?.name ?? i}.seal-${result.sequence}.proof.json`, p)}>
                    proof.json
                  </button>
                </li>
              ))}
            </ul>
            <p className="font-mono text-xs text-muted">
              Without this website: node verify.mjs https://testnet.mirrornode.hedera.com {result.sequence}
            </p>
          </div>
        ) : null}
      </section>
      <FileVault line="Integrity receipt · the file itself" />
    </main>
  );
}
