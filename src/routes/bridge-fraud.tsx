import { createFileRoute } from "@tanstack/react-router";
import { BRIDGE_FRAUD_HONESTY } from "@/lib/qvitrn/bridge-fraud";
import { TOPIC_ID } from "@/lib/qvitrn/constants";

export const Route = createFileRoute("/bridge-fraud")({
  component: function BridgeFraudPage() {
    return (
      <main className="mx-auto max-w-3xl px-4 py-10">
        <p className="font-mono text-xs uppercase tracking-widest text-muted">I5 research prototype</p>
        <h1 className="mt-2 font-serif text-4xl">Optimistic bridge fraud challenge</h1>
        <p className="mt-4 text-sm leading-relaxed text-ink/80">{BRIDGE_FRAUD_HONESTY}</p>
        <p className="mt-2 font-mono text-xs text-muted">Topic {TOPIC_ID}. POST /api/bridge-fraud op=claim|challenge. Desk demo script.</p>
        <div className="mt-6 border border-amber-700/40 bg-amber-50 p-4 font-mono text-xs text-amber-950">
          Mode: <code>optimistic-fraud</code> (additive). PROTOTYPE — no real TVL. Conflicting header + ML-DSA-65 challenge wins a tiny bond.
        </div>
      </main>
    );
  },
});
