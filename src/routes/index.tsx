import { createFileRoute, Link } from "@tanstack/react-router";
import { Desk } from "@/components/qvitrn/desk";
import { getDesk } from "@/lib/qvitrn/fns";
import { QuickRun } from "@/components/qvitrn/quick-run";

export const Route = createFileRoute("/")({
  loader: () => getDesk(),
  component: Home,
});

function Home() {
  const initial = Route.useLoaderData();
  return (
    <>
      <div className="mx-auto w-full max-w-3xl px-4 pt-6">
        <section className="flex flex-col gap-2 border-2 border-ink p-4" data-testid="home-product">
          <p className="font-mono text-xs tracking-widest text-muted uppercase">Start here</p>
          <h2 className="font-serif text-3xl">Seal files. Verify them from the mirror.</h2>
          <p className="text-sm">
            A batch of files, one ML-DSA-65 signature over their Merkle root. Each leaf covers every byte of its file. The signature, leaf list and key
            stay on a public Hedera topic, so anyone can re-check a seal with only a mirror node, without this site.
          </p>
          <div className="flex flex-wrap gap-2">
            <Link className="border border-ink bg-ink px-4 py-2 font-mono text-sm text-paper" to="/seal">
              Seal files
            </Link>
            <Link className="border border-ink px-4 py-2 font-mono text-sm" to="/verify">
              Verify a seal
            </Link>
            <a className="border border-line px-4 py-2 font-mono text-sm" href="/tools/verify.mjs" download>
              verify.mjs
            </a>
          </div>
          <p className="font-mono text-xs text-muted">The desk below and every page under "Demos" are testnet demos of the same mechanism.</p>
        </section>
        <QuickRun ids={["desk"]} title="Run the desk circuit with your wallet" />
      </div>
      <Desk initial={initial} />
    </>
  );
}
