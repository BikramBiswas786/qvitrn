import { createFileRoute } from "@tanstack/react-router";
import { ROYALTY_GATE_HONESTY } from "@/lib/qvitrn/royalty-gate";
import { TOPIC_ID } from "@/lib/qvitrn/constants";

export const Route = createFileRoute("/royalty-gate")({
  component: function RoyaltyGatePage() {
    return (
      <main className="mx-auto max-w-3xl px-4 py-10">
        <p className="font-mono text-xs uppercase tracking-widest text-muted">W13 research prototype</p>
        <h1 className="mt-2 font-serif text-4xl">Checkpoint-gated royalty</h1>
        <p className="mt-4 text-sm leading-relaxed text-ink/80">{ROYALTY_GATE_HONESTY}</p>
        <p className="mt-2 font-mono text-xs text-muted">Topic {TOPIC_ID}. No real TVL. Use POST /api/royalty-gate with op=checkpoint|pay (desk demo script).</p>
        <div className="mt-6 border border-amber-700/40 bg-amber-50 p-4 font-mono text-xs text-amber-950">
          Mode: <code>checkpoint-gated</code> (additive). PROTOTYPE — tiny testnet amounts only. Not a production royalty engine.
        </div>
      </main>
    );
  },
});
