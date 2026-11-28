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
        <p>Biotech lab or M&A. Two distinct keys must sign. Both fingerprints are written to the test log. This page cannot confirm they belong to two different people. There is no viewer list and no watermark.</p>
        <p>Anyone holding a receipt. Verify a receipt returns Pass, Check needed, or Did not pass. A pass shows the key fingerprint that signed. It does not name the person.</p>
        <p>This preview is not a regulated deployment and not a paid data room.</p>
      </section>
      <section className="flex flex-col gap-3 text-sm leading-relaxed" data-testid="raise-scope">
        <h2 className="font-serif text-2xl">Ready now, and what funding buys</h2>
        <p>Ready now: a browser ML-DSA-65 signature, a SHA-384 file fingerprint, and a public test-log line you can open on HashScan. The file stays on the computer. No account. No wallet.</p>
        <ul className="list-disc space-y-1 pl-5">
          <li>A mainnet topic and a paid operator, so the log is not a test network.</li>
          <li>An independent review of the signature and the write path.</li>
          <li>A receipt from a time-stamping authority. This preview is not one.</li>
          <li>A hardware key store. This page is not an HSM.</li>
          <li>Identity on the two keys, a viewer list, and a watermark. Those are not here.</li>
        </ul>
        <p>Funding pays for that list. It does not change what the four desks do today.</p>
      </section>
      <p className="font-mono text-xs text-mist">No account. No wallet. No test credit. Test network only. A receipt is not legal evidence.</p>
    </main>
  );
}
