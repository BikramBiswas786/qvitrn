import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { showOmission } from "@/lib/qvitrn/fns";

export const Route = createFileRoute("/fault")({ component: Fault });

function Fault() {
  const show = useServerFn(showOmission);
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState<string | null>(null);

  async function run() {
    setBusy(true);
    try {
      const result = await show({ data: { leaf: "omitted" } });
      setText(result.ok ? `${result.fault ? "Fault" : "No fault"}. ${result.detail} Tokens moved: no.` : result.detail);
    } catch (err) {
      setText(err instanceof Error ? err.message : "The check failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-16">
      <header>
        <p className="font-mono text-xs tracking-widest text-muted uppercase">Stage 10</p>
        <h1 className="mt-2 font-serif text-4xl">Omitted leaf</h1>
        <p className="mt-3 text-sm leading-6">
          The operator key signs a receipt for a leaf that is not in the root. The check is deterministic. No bond moves,
          because there is no referee contract and the escrow account does not exist.
        </p>
      </header>
      <button type="button" className="min-h-11 border border-ink px-3 text-sm disabled:opacity-40" disabled={busy} onClick={() => void run()}>
        {busy ? "Signing…" : "Sign an omitted leaf"}
      </button>
      {text ? <p className="text-sm leading-6">{text}</p> : null}
      <p className="text-sm leading-6">
        A scheduled refund is not sent. The desk will not call ScheduleCreate against an account that has not been created
        as a 2-of-3 threshold key.
      </p>
    </main>
  );
}
