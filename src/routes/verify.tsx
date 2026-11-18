import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { MidnightProduct } from "@/components/qvitrn/midnight-product";
import { useSeat } from "@/components/qvitrn/seat-bar";
import { entry, fromHex, leafHasher, MAIN_TOPIC, MIRROR_ALLOWLIST, toHex, verifyInclusion, verifySeal, type SealProof, type SealReport } from "@/lib/qvitrn/seal-batch.mjs";
import { ModelPanel } from "@/components/models/model-panel";

export const Route = createFileRoute("/verify")({
  validateSearch: (s: Record<string, unknown>): { seq?: string } => ({ seq: typeof s.seq === "string" || typeof s.seq === "number" ? String(s.seq) : undefined }),
  component: VerifyPage,
});

const DEFAULT_MIRROR = "https://testnet.mirrornode.hedera.com";
type FileCheck = { name: string; size: number; ok: boolean; detail: string };

async function leafOf(file: File): Promise<string> {
  const h = leafHasher(file.size);
  const step = 4 * 1024 * 1024;
  for (let o = 0; o < file.size; o += step) h.update(new Uint8Array(await file.slice(o, Math.min(file.size, o + step)).arrayBuffer()));
  return toHex(h.digest());
}

function VerifyPage() {
  const seat = useSeat();
  const search = Route.useSearch();
  const [mirror, setMirror] = useState(DEFAULT_MIRROR);
  const [seq, setSeq] = useState(search.seq ?? "");
  const [files, setFiles] = useState<File[]>([]);
  const [proofs, setProofs] = useState<SealProof[]>([]);
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<SealReport | null>(null);
  const [checks, setChecks] = useState<FileCheck[]>([]);
  const [failure, setFailure] = useState<{ code: string; detail: string } | null>(null);
  const [hosts, setHosts] = useState<string[]>([]);

  useEffect(() => {
    if (search.seq) setSeq(search.seq);
  }, [search.seq]);

  async function run() {
    setBusy(true);
    setReport(null);
    setChecks([]);
    setFailure(null);
    const seen = new Set<string>();
    // Every request of this check goes through this wrapper, so the page shows which hosts were asked.
    const watched: typeof fetch = (input, init) => {
      seen.add(new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url).host);
      setHosts([...seen]);
      return fetch(input, init);
    };
    try {
      const r = await verifySeal({ mirror: mirror.replace(/\/+$/, "").replace(/\/api\/v1$/, ""), seq: Number(seq), fetchImpl: watched });
      setReport(r);
      const root = fromHex(r.commitment.root);
      const out: FileCheck[] = [];
      for (const f of files) {
        if (!f.size) {
          out.push({ name: f.name, size: 0, ok: false, detail: "EMPTY_FILE: a zero-byte file cannot be covered" });
          continue;
        }
        const leaf = await leafOf(f);
        const hit = r.leaves.find((l) => l.leaf === leaf && l.length === f.size);
        if (hit) out.push({ name: f.name, size: f.size, ok: true, detail: `every byte hashed; leaf ${hit.index} of ${r.leaves.length}, declared length ${hit.length} matches` });
        else {
          const sameLen = r.leaves.filter((l) => l.length === f.size).length;
          out.push({ name: f.name, size: f.size, ok: false, detail: `FILE_NOT_IN_BATCH: leaf ${leaf.slice(0, 16)}… is not in the leaf list${sameLen ? ` (${sameLen} leaf/leaves declare ${f.size} bytes, but the bytes differ)` : ""}` });
        }
      }
      for (const p of proofs) {
        const l = r.leaves[p.index];
        const good = p.seq === Number(seq) && p.n === r.leaves.length && l && l.leaf === p.leaf && l.length === p.length && verifyInclusion(entry(p.length, fromHex(p.leaf)), p.index, p.n, p.path.map(fromHex), root);
        out.push({ name: `proof for leaf ${p.index}`, size: p.length, ok: Boolean(good), detail: good ? `inclusion path of ${p.path.length} nodes reaches the root` : "BAD_PROOF: does not match this seal's leaf list and root" });
      }
      setChecks(out);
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

  const allOk = report && checks.every((c) => c.ok);
  return seat.chain === "midnight" ? <MidnightProduct kind="verify" /> : (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-4 py-8" data-page="verify">
      <header>
        <p className="font-mono text-xs tracking-widest text-muted uppercase">q-vitrn/seal@1 · mirror only</p>
        <h1 className="mt-1 font-serif text-4xl">Verify a seal. Trust the ledger, not us.</h1>
        <ul className="mt-3 grid gap-2 text-sm sm:grid-cols-3">
          <li className="border border-line px-3 py-2"><strong>What this page does.</strong> It checks one Hedera topic sequence from the public mirror.</li>
          <li className="border border-line px-3 py-2"><strong>What you need.</strong> A sequence number. No wallet and no sign-in.</li>
          <li className="border border-line px-3 py-2"><strong>What you get.</strong> PASS, or the exact rule that failed.</li>
        </ul>
        <p className="mt-3 text-lg leading-relaxed">
          Paste a sequence number and get a straight answer: PASS, or the exact rule that failed. No account, no sign-in, no Q-VITRN server in the loop.
        </p>
        <p className="mt-2 text-sm">
          Two inputs: a mirror and a main-topic sequence. This page runs the same rules as <a className="underline" href="/tools/verify.mjs" download>verify.mjs</a> in your
          browser and asks only the Hedera mirror (allowed: {MIRROR_ALLOWLIST.join(", ")}). It calls no Q-VITRN API. It checks that the key was announced in earlier
          sequences, that every witness chunk is on the mirror, that no leaf is empty, that the leaf list rebuilds the root, and that the ML-DSA-65 signature
          verifies. Files you add are hashed here in full and matched against the leaf list. <a className="underline" href="/tools/SEAL-SPEC.md">Spec</a> ·{" "}
          <Link className="underline" to="/seal">Seal files</Link>
        </p>
      </header>
      <ModelPanel where="verify" seal={report?.ok ? { sequence: report.seq, root: report.commitment.root, keyId: report.commitment.key } : null} />
      <section className="flex flex-col gap-3 border border-ink p-4">
        <label className="flex flex-col gap-1 text-sm">
          Mirror node
          <input className="border border-line bg-paper px-2 py-1 font-mono text-sm" value={mirror} onChange={(e) => setMirror(e.target.value.trim())} data-testid="verify-mirror" />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Sequence on main topic {MAIN_TOPIC}
          <input className="border border-line bg-paper px-2 py-1 font-mono text-sm" value={seq} onChange={(e) => setSeq(e.target.value.trim())} placeholder="694" data-testid="verify-seq" />
        </label>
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
      {busy || failure || report ? (
        <section className="flex flex-col gap-2 border border-ink p-4" data-testid="verify-report" data-result={busy ? "running" : failure ? failure.code : allOk ? "PASS" : "FILE_FAIL"}>
          {report ? (
            <ul className="flex flex-col gap-1 font-mono text-xs">
              {report.steps.map((s, i) => (
                <li key={i}>✓ {s}</li>
              ))}
            </ul>
          ) : null}
          {checks.length ? (
            <ul className="flex flex-col gap-1 font-mono text-xs" data-testid="verify-files-result">
              {checks.map((c, i) => (
                <li key={i} className={c.ok ? "" : "text-red-700"}>
                  {c.ok ? "✓" : "✗"} {c.name} ({c.size.toLocaleString()} bytes): {c.detail}
                </li>
              ))}
            </ul>
          ) : null}
          {report ? <p className={`font-serif text-2xl ${allOk ? "text-signal" : "text-red-400"}`}>{allOk ? "PASS: every rule holds." : "The seal holds, but a file or proof you added is not covered by it."}</p> : null}
          {failure ? (
            <p className="font-serif text-xl text-red-700">
              FAIL {failure.code}: {failure.detail}
            </p>
          ) : null}
          <p className="font-mono text-xs text-muted" data-testid="verify-hosts">
            Hosts this check contacted: {hosts.join(", ") || "none yet"}
          </p>
        </section>
      ) : null}
      <section className="flex flex-col gap-1 text-sm">
        <h2 className="font-serif text-xl">Works even if this website disappears</h2>
        <pre className="overflow-x-auto border border-line p-2 font-mono text-xs">{`curl -O https://qvitrn.vercel.app/tools/verify.mjs   # once; keep your own copy
npm i @noble/post-quantum@0.7.1 @noble/hashes@2.4.0
node verify.mjs ${DEFAULT_MIRROR} ${seq || "694"}`}</pre>
        <p className="text-muted">Keep your own copy and your proof outlives us: it was re-run with this website blocked and still passed. Exit 0 only if every rule passes. The script throws before contacting any host that is not an allowlisted mirror.</p>
      </section>
    </main>
  );
}
