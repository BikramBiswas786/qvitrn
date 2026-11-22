import { ARTIFACTS, CLAIM, DEMO_LIMIT } from "@/lib/midnight/binding.mjs";

export function BindingRecord({ active }: { active?: string }) {
  return (
    <section className="border border-line p-3 text-sm" data-testid="midnight-binding">
      <p className="font-serif text-lg">Which object this is</p>
      <p className="mt-1" data-testid="midnight-demo-limit">{DEMO_LIMIT}</p>
      <div className="mt-3 grid gap-2">
        {ARTIFACTS.map((row) => (
          <article key={row.id} className="border border-line px-2 py-2" data-artifact={row.id} data-active={active === row.id ? "yes" : "no"}>
            <p className="font-mono text-[11px] uppercase tracking-widest">{row.name}{active === row.id ? " · this page" : ""}</p>
            <p className="mt-1">{row.checks}</p>
            <p className="mt-1 text-muted">{row.where}</p>
            <p className="mt-1">{row.doesNot}</p>
          </article>
        ))}
      </div>
    </section>
  );
}

export function PreviewLimits() {
  return (
    <section className="border border-line p-3 text-sm" data-testid="midnight-limits">
      <p className="font-mono text-[11px] uppercase tracking-widest">Midnight Preview technical demo — testnet, unaudited, not production enforcement.</p>
      <p className="mt-2">{CLAIM}</p>
      <p className="mt-2">This Preview demonstrates application-layer post-quantum receipt verification and an on-chain Compact binding check. The Compact circuit does not currently verify ML-DSA or SLH-DSA signatures in this flow. Wallet transaction authorization remains separate and is not claimed to be post-quantum. The system is not independently audited and is not presented as production custody, customer recovery, or production CI enforcement.</p>
    </section>
  );
}

