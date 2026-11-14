import { useState } from "react";
import { rehearseLattice } from "@/lib/continuity/lattice.mjs";
import { FolioDesk } from "@/components/recovery/folio";
import { ServiceDesk } from "@/components/recovery/servicedesk";
import { SlipDesk } from "@/components/recovery/slipdesk";

type Step = { id: string; ok: boolean; detail: string };

export function CategoryDesks() {
  const [busy, setBusy] = useState(false);
  const [steps, setSteps] = useState<Step[] | null>(null);
  const [note, setNote] = useState("Not run. One process. Not an audit. Not sold.");

  async function run() {
    setBusy(true);
    await new Promise((resolve) => setTimeout(resolve, 30));
    try {
      const report = (await rehearseLattice("lattice-canary")) as { ok: boolean; ms: number; steps: Step[] };
      setSteps(report.steps);
      setNote(report.ok ? `Lattice rehearsal passed in ${report.ms} ms. Feldman is classical. Both category-5 signatures are one process.` : "Lattice rehearsal failed closed.");
    } catch (cause) {
      setNote(cause instanceof Error ? cause.message : "lattice rehearsal failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mt-8 border border-line bg-paper p-4" data-testid="category5-desks">
      <p className="font-mono text-xs tracking-widest text-muted uppercase">Local category-5 desks · not sold</p>
      <h2 className="mt-1 font-serif text-3xl">One stronger desk, not their products</h2>
      <p className="mt-2 max-w-2xl text-sm leading-relaxed">
        These run in this browser. They do not open an existing vault file, write the Hedera topic, or replace a mailbox, a calendar, a hosted alias, or an identity login. ML-DSA-87 and SLH-DSA-SHA2-256f are both required. The paid stamp on this site stays ML-DSA-65.
      </p>
      <button type="button" className="mt-3 min-h-11 border border-ink px-3 font-mono text-xs" data-testid="lattice-run" disabled={busy} onClick={run}>
        {busy ? "Running lattice…" : "Run the lattice rehearsal"}
      </button>
      <p className="mt-2 text-sm" data-testid="lattice-status" role="status">{note}</p>
      {steps ? (
        <ul className="mt-2 flex flex-col gap-1" data-testid="lattice-steps">
          {steps.map((step) => (
            <li key={step.id} className="font-mono text-xs">
              {step.ok ? "pass" : "fail"} {step.id} — {step.detail}
            </li>
          ))}
        </ul>
      ) : null}
      <SlipDesk />
      <ServiceDesk />
      <FolioDesk />
    </section>
  );
}
