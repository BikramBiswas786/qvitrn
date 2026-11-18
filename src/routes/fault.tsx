import { createFileRoute } from "@tanstack/react-router";
import { MidnightRoute } from "@/components/qvitrn/midnight-route";
import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { showOmission } from "@/lib/qvitrn/fns";
import { QuickRun } from "@/components/qvitrn/quick-run";

export const Route = createFileRoute("/fault")({ component: function MidnightGated() {
    return <MidnightRoute kind="fault"><Fault /></MidnightRoute>;
  } });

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
        <QuickRun ids={["fault"]} />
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
        Vault 0.0.11354662 is already a 2-of-3 (operator + 0.0.10729772 + 0.0.10728892). This desk holds only the
        operator key among those three, so it cannot AccountUpdate the vault to include 0.0.11353344, and it will not
        slash the 10000 QVUSD bond alone. A scheduled bond move that needs your ScheduleSign stays proposed until a
        second vault key is available on this desk.
      </p>
    </main>
  );
}
