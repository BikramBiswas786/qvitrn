import { createFileRoute, Link } from "@tanstack/react-router";
import { runStages } from "@/lib/qvitrn/stages";

// runStages() cuts fresh keys and nonces, so running it once on the server and again in the browser
// produced different text and React hydration error #418. Run it once in the loader; the client
// reuses the dehydrated result.
export const Route = createFileRoute("/stages")({ loader: () => runStages(), component: Stages });

const stageLinks: Record<number, string> = {
  1: "/stamp",
  2: "/rollup",
  3: "/batch",
  4: "/job",
  5: "/relay",
  6: "/escrow",
  7: "/tescrow",
  8: "/guard",
  9: "/tthreshold",
  10: "/fault",
};

function Stages() {
  const rows: Awaited<ReturnType<typeof runStages>> = Route.useLoaderData();
  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-16">
      <header>
        <p className="font-mono text-xs tracking-widest text-muted uppercase">Ten stages</p>
        <h1 className="mt-2 font-serif text-4xl">Ten stages, all live on testnet, all checkable</h1>
        <p className="mt-3 text-sm leading-6">
          Each row is a function in this repository. All ten are live under the owner rule of 8 November 2026; each detail
          line states the signer type. Topic 0.0.11345042. provesHardware and qrng stay false. Open the linked desk page
          to operate that stage yourself.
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
            {stageLinks[row.stage] ? (
              <p className="mt-2">
                <a className="font-mono text-sm underline" href={stageLinks[row.stage]}>
                  Open {stageLinks[row.stage]}
                </a>
              </p>
            ) : null}
          </li>
        ))}
      </ol>
      <p className="mt-2 text-sm">
        Research extras: <Link to="/royalty-gate">/royalty-gate</Link> · <Link to="/bridge-fraud">/bridge-fraud</Link> ·{" "}
        <Link to="/ladder">/ladder</Link> · <Link to="/jobbatch">/jobbatch</Link>
      </p>
    </main>
  );
}
