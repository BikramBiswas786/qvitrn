import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { useUserWallet, WalletBar } from "@/components/qvitrn/quick-run";
import { EvidenceLinks } from "@/components/qvitrn/evidence";
import { leafOfFile, sealFiles, type LeafFile, type SealResult } from "@/lib/qvitrn/seal-browser";
import { SEAL_MAX_FILES, SEAL_PRICE_QVUSD } from "@/lib/qvitrn/seal-request";
import { ONBOARD_TOPIC_ID } from "@/lib/qvitrn/onboard-core.mjs";

export const Route = createFileRoute("/seal")({ component: SealPage });

const HS = "https://hashscan.io/testnet";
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
  const [profile, setProfile] = useState("ML-DSA-65");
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
      const r = await sealFiles({ evm: w.evm, payer: w.status.accountId, profile, files, onStep: setStep });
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
        <p className="mt-2 text-sm">
          One batch, one lattice signature. Each file's leaf is SHA-384 over the domain, its length and <strong>every byte</strong>; no byte range is left out,
          and an empty file cannot be sealed. The {profile} signature, the leaf list and your public key go on the public material topic; one short
          commitment goes on the main topic. Anyone can check it later from the mirror alone with <Link className="underline" to="/verify">Verify</Link> or{" "}
          <a className="underline" href="/tools/verify.mjs" download>verify.mjs</a>, without this website. Format: <a className="underline" href="/tools/SEAL-SPEC.md">SEAL-SPEC.md</a>.
        </p>
        <p className="mt-2 text-sm text-muted">
          Files never leave this browser; only their leaves are sent. Price: {SEAL_PRICE_QVUSD} QVUSD of test credit per batch of up to {SEAL_MAX_FILES} files,
          checked before any charge and refunded once if the seal still refuses. Your Hedera account key stays ECDSA (Hedera has no post-quantum account key yet);
          the seal itself is ML-DSA.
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
        <label className="flex flex-wrap items-center gap-2 text-sm">
          Profile
          <select className="border border-line bg-paper px-2 py-1 font-mono text-sm" value={profile} onChange={(e) => setProfile(e.target.value)} data-testid="seal-profile">
            <option value="ML-DSA-65">ML-DSA-65 (default, NIST category 3, 3,309-byte signature, 4 chunks)</option>
            <option value="ML-DSA-87">ML-DSA-87 (NIST category 5, 4,627-byte signature, 5 chunks)</option>
          </select>
        </label>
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
              <a className="underline" href={`${HS}/topic/${result.topic}/message/${result.sequence}`} target="_blank" rel="noreferrer">
                Hashscan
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
                  {files[i]?.name ?? `leaf ${i}`}: leaf {p.index}, path {p.path.length} nodes{" "}
                  <button type="button" className="underline" onClick={() => download(`${files[i]?.name ?? i}.seal-${result.sequence}.proof.json`, p)}>
                    proof.json
                  </button>
                </li>
              ))}
            </ul>
            <p className="font-mono text-xs text-muted">
              Offline check: node verify.mjs --seq {result.sequence} --file {files[0]?.name ?? "yourfile"}
            </p>
          </div>
        ) : null}
      </section>
    </main>
  );
}
