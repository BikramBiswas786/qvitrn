import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { verifySeal, type SealProof, type SealReport } from "@/lib/qvitrn/seal-core.mjs";

export const Route = createFileRoute("/verify")({
  validateSearch: (s: Record<string, unknown>): { seq?: string } => ({ seq: typeof s.seq === "string" || typeof s.seq === "number" ? String(s.seq) : undefined }),
  component: VerifyPage,
});

const DEFAULT_MIRROR = "https://testnet.mirrornode.hedera.com";

function VerifyPage() {
  const search = Route.useSearch();
  const [mirror, setMirror] = useState(DEFAULT_MIRROR);
  const [topic, setTopic] = useState("0.0.11345042");
  const [seq, setSeq] = useState(search.seq ?? "");
  const [files, setFiles] = useState<File[]>([]);
  const [proofs, setProofs] = useState<SealProof[]>([]);
  const [busy, setBusy] = useState(false);
  const [steps, setSteps] = useState<string[]>([]);
  const [report, setReport] = useState<SealReport | null>(null);
  const [failure, setFailure] = useState<{ code: string; detail: string } | null>(null);
  const [hosts, setHosts] = useState<string[]>([]);

  useEffect(() => {
    if (search.seq) setSeq(search.seq);
  }, [search.seq]);

  async function run() {
    setBusy(true);
    setSteps([]);
    setReport(null);
    setFailure(null);
    const seen = new Set<string>();
    // Every request this check makes goes through this wrapper, so the page can show that only the mirror was asked.
    const watched: typeof fetch = (input, init) => {
      seen.add(new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url).origin);
      setHosts([...seen]);
      return fetch(input, init);
    };
    try {
      const fileBytes = await Promise.all(files.map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })));
      const r = await verifySeal({ mirror: mirror.replace(/\/+$/, "").replace(/\/api\/v1$/, ""), topic: topic.trim(), seq: Number(seq), files: fileBytes, proofs, fetchImpl: watched, onStep: (s) => setSteps((p) => [...p, s]) });
      setReport(r);
    } catch (err) {
      const e = err as { code?: string; detail?: string; message?: string };
      setFailure({ code: e.code ?? "ERROR", detail: e.detail ?? e.message ?? String(err) });
    } finally {
      setBusy(false);
    }
  }

  async function pickProofs(list: FileList | null) {
    const out: SealProof[] = [];
    for (const f of Array.from(list ?? [])) {
      try {
        const v = JSON.parse(await f.text()) as SealProof | SealProof[];
        out.push(...(Array.isArray(v) ? v : [v]));
      } catch {
        setFailure({ code: "BAD_PROOF", detail: `${f.name} is not JSON` });
      }
    }
    setProofs(out);
  }

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-4 py-8" data-page="verify">
      <header>
        <p className="font-mono text-xs tracking-widest text-muted uppercase">q-vitrn/seal@1 · mirror only</p>
        <h1 className="mt-1 font-serif text-4xl">Verify a seal</h1>
        <p className="mt-2 text-sm">
          This page runs the same code as <a className="underline" href="/tools/verify.mjs" download>verify.mjs</a>, in your browser, and asks only the
          Hedera mirror node you name. It does not call any Q-VITRN API. It fetches the commitment, checks that the key was announced in an earlier
          sequence, reassembles the signature and leaf list from the material topic, rebuilds the Merkle root, checks the ML-DSA signature, and, for each
          file you add, hashes every byte and checks its inclusion path. It fails closed on a missing or reordered chunk, an empty or partial range, a
          length mismatch, or a changed byte. <a className="underline" href="/tools/SEAL-SPEC.md">Spec</a> · <Link className="underline" to="/seal">Seal files</Link>
        </p>
      </header>
      <section className="flex flex-col gap-3 border border-ink p-4">
        <label className="flex flex-col gap-1 text-sm">
          Mirror node
          <input className="border border-line bg-paper px-2 py-1 font-mono text-sm" value={mirror} onChange={(e) => setMirror(e.target.value.trim())} data-testid="verify-mirror" />
        </label>
        <div className="flex flex-wrap gap-3">
          <label className="flex flex-col gap-1 text-sm">
            Main topic
            <input className="border border-line bg-paper px-2 py-1 font-mono text-sm" value={topic} onChange={(e) => setTopic(e.target.value.trim())} />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            Sequence
            <input className="border border-line bg-paper px-2 py-1 font-mono text-sm" value={seq} onChange={(e) => setSeq(e.target.value.trim())} placeholder="606" data-testid="verify-seq" />
          </label>
        </div>
        <label className="flex flex-col gap-1 text-sm">
          Files to check (optional; hashed here, never uploaded)
          <input type="file" multiple onChange={(e) => setFiles(Array.from(e.target.files ?? []))} data-testid="verify-files" />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Inclusion proofs (optional .proof.json)
          <input type="file" multiple accept=".json,application/json" onChange={(e) => void pickProofs(e.target.files)} data-testid="verify-proofs" />
        </label>
        <button type="button" className="self-start border border-ink bg-ink px-4 py-2 font-mono text-sm text-paper disabled:opacity-40" disabled={busy || !/^\d+$/.test(seq)} onClick={() => void run()} data-testid="verify-run">
          {busy ? "Checking…" : "Verify from the mirror"}
        </button>
      </section>
      {steps.length || failure || report ? (
        <section className="flex flex-col gap-2 border border-ink p-4" data-testid="verify-report" data-result={report ? "PASS" : failure ? failure.code : "running"}>
          <ul className="flex flex-col gap-1 font-mono text-xs">
            {steps.map((s, i) => (
              <li key={i}>✓ {s}</li>
            ))}
          </ul>
          {report ? <p className="font-serif text-2xl text-green-800">PASS: every rule holds.</p> : null}
          {failure ? (
            <p className="font-serif text-xl text-red-700">
              FAIL {failure.code}: {failure.detail}
              {failure.code === "NOT_A_SEAL" ? " (this message predates q-vitrn/seal@1 or is another kind of record)" : ""}
            </p>
          ) : null}
          <p className="font-mono text-xs text-muted" data-testid="verify-hosts">
            Hosts this check contacted: {hosts.join(", ") || "none yet"}
          </p>
        </section>
      ) : null}
      <section className="flex flex-col gap-1 text-sm">
        <h2 className="font-serif text-xl">Without this website</h2>
        <pre className="overflow-x-auto border border-line p-2 font-mono text-xs">{`curl -O https://qvitrn.vercel.app/tools/verify.mjs   # or copy it from the repo: tools/verify.mjs
npm i @noble/post-quantum@0.7.1 @noble/hashes@2.4.0
node verify.mjs --mirror ${DEFAULT_MIRROR} --seq ${seq || "606"} --file yourfile.pdf`}</pre>
        <p className="text-muted">Exit 0 only if every rule passes. The script refuses to contact any host except the mirror you pass.</p>
      </section>
    </main>
  );
}
