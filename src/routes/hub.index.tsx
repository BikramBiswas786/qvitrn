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
      <section className="flex flex-col gap-3 text-sm leading-relaxed">
        <h2 className="font-serif text-2xl">Who this preview is for</h2>
        <p>Inventor, journalist, or lawyer. Record a file fingerprint. The words you type stay in the receipt on this computer. The log is a test network. It is not a court order.</p>
        <p>Bank, hospital, or defence. Mark the algorithms you paste as Keep, Replace, or Review. This is not an HSM, and it does not prove compliance.</p>
        <p>Biotech lab or M&A. Two keys sign one file. This page cannot confirm they belong to two different people. There is no viewer list and no watermark.</p>
        <p>Anyone holding a receipt. Verify a receipt returns Pass, Check needed, or Did not pass.</p>
        <p>This preview is not a regulated deployment and not a paid data room.</p>
      </section>
      <p className="font-mono text-xs text-mist">No account. No wallet. No test credit. Test network only. A receipt is not legal evidence.</p>
    </main>
  );
}
