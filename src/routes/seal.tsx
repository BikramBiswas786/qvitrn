import { RailAnchor } from "@/components/qvitrn/rail-anchor";
import { MidnightProduct } from "@/components/qvitrn/midnight-product";
import { useSeat } from "@/components/qvitrn/seat-bar";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { useUserWallet, WalletBar } from "@/components/qvitrn/quick-run";
import { EvidenceLinks } from "@/components/qvitrn/evidence";
import { leafOfFile, sealFiles, type LeafFile, type SealResult } from "@/lib/qvitrn/seal-browser";
import { SEAL_MAX_FILES, SEAL_PRICE_QVUSD } from "@/lib/qvitrn/seal-request";
import { ONBOARD_TOPIC_ID } from "@/lib/qvitrn/onboard-core.mjs";
import { ProductStrip } from "@/components/qvitrn/product-strip";
import { FileVault } from "@/components/qvitrn/file-vault";
import { MATERIAL_TOPIC_ID, LEGACY_MATERIAL_TOPIC_ID } from "@/lib/qvitrn/constants";
import { ModelPanel } from "@/components/models/model-panel";
import { useModel } from "@/components/models/use-model";
import { hybridSealReceipt, prepareSealHybrid } from "@/lib/models/seal-hybrid.mjs";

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
  const seat = useSeat();
  const w = useUserWallet();
  const [files, setFiles] = useState<LeafFile[]>([]);
  const [hashing, setHashing] = useState("");
  const [step, setStep] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [refund, setRefund] = useState<{ ok: boolean; detail: string; refundSequence?: string; refundCreditTx?: string } | null>(null);
  const [result, setResult] = useState<SealResult | null>(null);
  const [model] = useModel();
  const [hybridNote, setHybridNote] = useState("");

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
    setHybridNote("");
    try {
      // Hybrid at seal time: a category-5 pair signs these files' leaves first; the pair and its trust root
      // join the batch as two more leaves, so the ML-DSA-65 seal and the ledger timestamp cover them.
      let prepared: ReturnType<typeof prepareSealHybrid> | null = null;
      let batch = files;
      if (model === "hybrid") {
        if (files.length + 2 > SEAL_MAX_FILES) throw new Error(`Hybrid adds 2 leaves; pick at most ${SEAL_MAX_FILES - 2} files.`);
        setStep("Signing the file leaves with ML-DSA-87 and SLH-DSA-SHA2-256f in this browser");
        await new Promise((r) => setTimeout(r, 0));
        prepared = prepareSealHybrid(files);
        batch = [...files, ...prepared.extra];
      }
      const r = await sealFiles({ evm: w.evm, payer: w.status.accountId, files: batch, onStep: setStep });
      if (r.ok && prepared) {
        download("qv-hybrid-seal-receipt.json", hybridSealReceipt({ sequence: r.result.sequence, root: r.result.root, keyId: r.result.keyId }, prepared));
        setHybridNote(`Hybrid receipt saved (qv-hybrid@2). The category-5 pair and its trust root are leaves ${files.length} and ${files.length + 1} of this seal. Check it on /verify with Hybrid selected.`);
      }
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

  return seat.chain === "midnight" ? <MidnightProduct kind="seal" /> : (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-4 py-8" data-page="seal">
      <header>
      <RailAnchor kind="seal" label="seal" />

        <p className="font-mono text-xs tracking-widest text-muted uppercase">q-vitrn/seal@1 · Hedera testnet</p>
        <h1 className="mt-1 font-serif text-4xl">Seal every byte. Let anyone prove it, even if this site is gone.</h1>
        <ul className="mt-3 grid gap-2 text-sm sm:grid-cols-3">
          <li className="border border-line px-3 py-2"><strong>What this page does.</strong> It fingerprints files in this browser and writes one Hedera testnet receipt.</li>
          <li className="border border-line px-3 py-2"><strong>What you need.</strong> A connected Hedera testnet wallet and one free setup from Start.</li>
          <li className="border border-line px-3 py-2"><strong>What you get.</strong> A topic sequence and a witness anyone can check from the mirror.</li>
        </ul>
        <p className="mt-3 text-lg leading-relaxed">
          Up to {SEAL_MAX_FILES} files, one ML-DSA-65 (NIST FIPS 204) signature, one public receipt on Hedera. Change a single byte of any file and the check fails. Anyone can verify from the public Hedera mirror, with no account and no call to us.
        </p>
        <ul className="mt-3 grid gap-2 text-sm sm:grid-cols-3" data-testid="seal-proof-points">
          <li className="border border-line px-3 py-2"><strong className="font-serif text-xl">~4.3 s</strong><br />from Seal to receipt for 5 files (recorded testnet run)</li>
          <li className="border border-line px-3 py-2"><strong className="font-serif text-xl">4,096 files</strong><br />in one batch, sealed in 26.8 s (recorded testnet run)</li>
          <li className="border border-line px-3 py-2"><strong className="font-serif text-xl">0 calls to us</strong><br />to verify: verify.mjs passed with this website blocked</li>
        </ul>
        <ProductStrip
          line="Integrity receipt · batch"
          price={`${SEAL_PRICE_QVUSD} QVUSD of test credit per batch, up to ${SEAL_MAX_FILES} files. Refunded once if the seal refuses. Checking is always free.`}
          settles="Your files never leave this browser: only SHA-384 leaves are sent. The full ML-DSA-65 signature sits in a public witness anyone can re-read. No dollar invoice on testnet. On mainnet (planned, not live) you would pay HBAR from your own account for the network messages plus a published service fee."
          limit="A receipt proves the bytes; it is not a copy of them. If the original itself must stay sealed after this site is gone, put it in the vault too. The Hedera account that pays the fee still signs with ECDSA."
          links={[
            { to: "/vault", label: "Seal the file itself" },
            { to: "/verify", label: "Verify from the mirror" },
            { to: "/products", label: "Products" },
          ]}
        />
        <p className="mt-2 text-sm text-muted">Need the file itself locked, not just proven? Use <Link to="/vault" className="underline">Q-Vault</Link> for private post-quantum ciphertext. See <Link to="/products" className="underline">all products</Link>.</p>
        <p className="mt-2 text-sm">
          <strong>Built for records that must stand up later:</strong> archives proving a collection is unchanged, legal and evidence teams fixing a file set at a moment in time, and AI teams proving which model output or dataset they shipped. This page never takes custody of your files. It writes a fingerprint of every byte, and the files stay on your computer.
        </p>
        <p className="mt-2 text-sm">
          <strong>How it works.</strong> One batch, one ML-DSA-65 signature over the Merkle root. Each file's leaf is SHA-384 over the domain, its length and <strong>every byte</strong>: no
          byte range is skipped, and an empty file cannot be sealed. Your public key is announced first on the witness topic {MATERIAL_TOPIC_ID}; the signature
          chunks and the leaf list (each leaf with its declared length) follow there; one commitment under 1,024 bytes goes on the main topic 0.0.11345042. Seals already on {LEGACY_MATERIAL_TOPIC_ID} still verify. Check any seal from the mirror alone with <Link className="underline" to="/verify">Verify</Link> or{" "}
          <a className="underline" href="/tools/verify.mjs" download>verify.mjs</a>, no website needed. Open format: <a className="underline" href="/tools/SEAL-SPEC.md">SEAL-SPEC.md</a>.
        </p>
        <p className="mt-2 text-sm text-muted">
          Price: {SEAL_PRICE_QVUSD} QVUSD of test credit per batch of up to {SEAL_MAX_FILES} files,
          checked before any charge and refunded once if the seal still refuses. Live on Hedera testnet. The seal is ML-DSA-65; the Hedera account that pays for the
          messages still signs with ECDSA, because Hedera has no post-quantum account key type yet.
        </p>
      </header>
      <ModelPanel where="seal" seal={result ? { sequence: result.sequence, root: result.root, keyId: result.keyId } : null} />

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
        {model === "hybrid" ? (
          <p className="text-sm" data-testid="seal-hybrid-line">
            Hybrid is on: before the seal, a category-5 pair (ML-DSA-87 + SLH-DSA-SHA2-256f) signs these files' leaves in this browser. The pair and its trust root are sealed as 2 more leaves, so they carry the same ledger timestamp. Same price.
          </p>
        ) : null}
        {hybridNote ? <p className="font-mono text-xs" data-testid="seal-hybrid-note">{hybridNote}</p> : null}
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
