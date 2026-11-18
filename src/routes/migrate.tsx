import { createFileRoute, Link } from "@tanstack/react-router";
import { MidnightRoute } from "@/components/qvitrn/midnight-route";
import { useState } from "react";
import { TOPIC_ID } from "@/lib/qvitrn/constants";
import { MIGRATE_HONESTY } from "@/lib/qvitrn/migrate";
import { QuickRun } from "@/components/qvitrn/quick-run";

export const Route = createFileRoute("/migrate")({ component: function MidnightGated() {
    return <MidnightRoute kind="migrate"><MigratePage /></MidnightRoute>;
  } });

function MigratePage() {
  const [sequence, setSequence] = useState("");
  const [migrateMode, setMigrateMode] = useState<"ecdsa-mldsa65" | "threshold-2of3-mldsa65">("ecdsa-mldsa65");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(MIGRATE_HONESTY);
  const [receipt, setReceipt] = useState<string | null>(null);

  async function verify() {
    setBusy(true);
    try {
      const res = await fetch("/api/migrate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ op: "verify", sequence }),
      });
      const body = await res.json();
      setReceipt(JSON.stringify(body, null, 2));
      setNote(body.ok ? String(body.detail) : String(body.detail ?? "failed"));
    } catch {
      setNote("The verify route did not answer.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto max-w-3xl px-4 py-10">
      <p className="font-mono text-xs tracking-widest text-muted uppercase">Migration ceremony</p>
      <h1 className="mt-2 font-serif text-4xl">ECDSA → ML-DSA-65 bind</h1>
      <QuickRun ids={["migrate"]} />
      <label className="mt-4 block font-mono text-xs">
        Mode (additive)
        <select className="mt-1 w-full border border-line bg-paper px-3 py-2" value={migrateMode} onChange={(e) => setMigrateMode(e.target.value as typeof migrateMode)}>
          <option value="ecdsa-mldsa65">ecdsa-mldsa65 (default)</option>
          <option value="threshold-2of3-mldsa65">threshold-2of3-mldsa65</option>
        </select>
      </label>
      <p className="mt-4 text-lg leading-relaxed text-ink/90">{MIGRATE_HONESTY}</p>
      <p className="mt-2 font-mono text-xs text-muted">
        Topic {TOPIC_ID} · dual-sign offline then anchor · see also <Link to="/custody">/custody</Link>
      </p>
      <section className="mt-8 space-y-4 rounded border border-line bg-paper p-4">
        <label className="block font-mono text-xs">
          Topic sequence
          <input className="mt-1 w-full rounded border border-line p-2" value={sequence} onChange={(e) => setSequence(e.target.value)} />
        </label>
        <button type="button" disabled={busy || !sequence} onClick={verify} className="rounded bg-ink px-4 py-2 font-mono text-sm text-paper disabled:opacity-50">
          Verify receipt
        </button>
        {receipt ? <pre className="overflow-x-auto rounded bg-ink/5 p-3 font-mono text-xs">{receipt}</pre> : null}
      </section>
      <p className="mt-6 font-mono text-xs text-muted">{note}</p>
    </main>
  );
}
