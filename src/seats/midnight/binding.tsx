import { ARTIFACTS, DEMO_LIMIT } from "@/lib/midnight/binding.mjs";

export function BindingRecord({ active }: { active?: string }) {
  return (
    <section className="border border-line p-3 text-sm" data-testid="midnight-binding">
      <p className="font-serif text-lg">Which object this is</p>
      <p className="mt-1">{DEMO_LIMIT}</p>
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
