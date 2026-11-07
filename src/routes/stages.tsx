import { createFileRoute } from "@tanstack/react-router";
import { runStages } from "@/lib/qvitrn/stages";

export const Route = createFileRoute("/stages")({ component: Stages });

function Stages() {
  const rows = runStages();
  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-16">
      <header>
        <p className="font-mono text-xs tracking-widest text-muted uppercase">Ten stages</p>
        <h1 className="mt-2 font-serif text-4xl">What runs</h1>
        <p className="mt-3 text-sm leading-6">
          Each row is a function in this repository. Live means the check is the same one the desk uses. Partial means the
          function runs and does not touch Hedera. Refused means the advertised hardware or contract is not here.
        </p>
      </header>
      <ol className="flex flex-col gap-4">
        {rows.map((row) => (
          <li key={row.stage} className="border-t border-line pt-4">
            <p className="font-mono text-xs text-muted">
              {row.stage} · {row.status}
            </p>
            <h2 className="font-serif text-2xl">{row.name}</h2>
            <p className="mt-1 text-sm leading-6">{row.detail}</p>
            <p className="mt-2 font-mono text-xs break-all text-muted">
              {Object.entries(row.output)
                .map(([key, value]) => `${key}=${String(value)}`)
                .join(" · ")}
            </p>
          </li>
        ))}
      </ol>
      <p className="mt-2 text-sm">The topic post for stage 2 is /rollup.</p>
    </main>
  );
}
