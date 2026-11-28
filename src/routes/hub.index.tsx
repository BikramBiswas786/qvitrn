import { Link, createFileRoute } from "@tanstack/react-router";
import { HubHeader } from "@/components/hub/frame";
import { HUB } from "@/components/site/site-map";

export const Route = createFileRoute("/hub/")({
  head: () => ({
    meta: [
      { title: "Hub · Q-VITRN preview" },
      { name: "description", content: "Four small desks on a test network: check your readiness, release a file with two keys, record a file fingerprint, and verify a receipt. No account. No wallet. A receipt is not legal evidence." },
    ],
  }),
  component: HubIndex,
});

function HubIndex() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-10 sm:px-8" data-page="hub-index">
      <HubHeader />
      <header>
        <h1 className="font-serif text-4xl">Hub</h1>
        <p className="mt-3 text-lg leading-relaxed">Four desks on a test network. The file stays on this computer.</p>
      </header>
      <ul className="grid gap-3 sm:grid-cols-2">
        {HUB.map((tile) => (
          <li key={tile.to} className="rounded-lg border border-line-dark">
            <Link to={tile.to} className="block min-h-11 rounded-lg px-4 py-3 no-underline hover:bg-panel-2">
              <span className="block font-serif text-xl text-foam">{tile.name}</span>
              <span className="mt-1 block text-sm text-mist">{tile.line}</span>
            </Link>
          </li>
        ))}
      </ul>
      <p className="font-mono text-xs text-mist">No account. No wallet. No test credit. Test network only. A receipt is not legal evidence.</p>
    </main>
  );
}
