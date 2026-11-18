import { createFileRoute, Link } from "@tanstack/react-router";
import { MidnightRoute } from "@/components/qvitrn/midnight-route";
import { ModelSelector } from "@/components/models/model-selector";
import { useModel } from "@/components/models/use-model";
import { modelStatusCopy } from "@/lib/models/models.mjs";

export const Route = createFileRoute("/models")({ component: function MidnightGated() {
    return <MidnightRoute kind="models"><ModelsPage /></MidnightRoute>;
  } });

const ROWS: { name: string; makes: string; checks: string; trusts: string; costs: string; gives: string }[] = [
  {
    name: "Classic",
    makes: "One ML-DSA-65 signature over a Merkle root of your files, written to a public Hedera topic.",
    checks: "Anyone, from a public mirror, with verify.mjs or /verify. No account, no call to us.",
    trusts: "The ledger's ordering and the key announced before the seal.",
    costs: "A seal costs 1 QVUSD of test credit per batch on /seal. Checking is free.",
    gives: "A timestamped, public proof that outlives this website.",
  },
  {
    name: "New",
    makes: "A category-5 pair over a SHA-384 digest: ML-DSA-87 and SLH-DSA-SHA2-256f, two different math families.",
    checks: "Against a trust root the file does not carry. You need the owner fingerprint from the signer.",
    trusts: "The signer's pinned keys: ledger-pinned when the trust root is announced on the witness topic, pinned when you got the owner fingerprint another way, self-consistent only with neither.",
    costs: "Free. Runs in this tab. No ledger.",
    gives: "Stronger signature parameters and a hash-based fallback if one lattice scheme ever falls.",
  },
  {
    name: "Both",
    makes: "A classic seal and a separate category-5 pair, side by side.",
    checks: "Each one on its own, with its own verdict.",
    trusts: "Whatever each half trusts. The two are not bound to each other.",
    costs: "The classic seal's price, plus nothing for the pair.",
    gives: "Two independent records you can hand to two different checkers.",
  },
  {
    name: "Hybrid",
    makes: "One receipt. On /seal, a category-5 pair signs your files' leaves before the seal, and the pair plus its trust root are sealed with them, so the pair carries the seal's ledger timestamp. On other pages, a pair signs the ledger reference of a seal that already exists.",
    checks: "The mirror must confirm the ML-DSA-65 seal AND both category-5 signatures must verify over that exact reference.",
    trusts: "Both. If either half fails, the receipt fails, and the page says which half.",
    costs: "On /seal, the same seal price (2 more leaves in the batch). Binding an existing seal elsewhere is free.",
    gives: "A public ledger anchor and category-5 signatures that can't be peeled apart or moved to another seal.",
  },
];

function ModelsPage() {
  const [model] = useModel();
  const status = modelStatusCopy(model);
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-4 py-8" data-page="models">
      <header>
        <p className="font-mono text-xs tracking-widest text-muted uppercase">qv-models@1</p>
        <h1 className="mt-1 font-serif text-4xl">Four ways to seal. Pick the proof you want to hand over.</h1>
        <p className="mt-3 text-sm" data-testid="model-default">{status.defaultLine}</p>
        <p className="mt-1 text-sm" data-testid="model-active">{status.activeLine}</p>
        <p className="mt-3 text-lg leading-relaxed">
          Classic puts one ML-DSA-65 seal on a public ledger. New signs with a category-5 pair and no ledger at all. Both gives you one of each. Hybrid welds them into a single receipt that fails the moment either half does.
        </p>
        <p className="mt-2 text-sm text-muted">
          Your pick is stored in this browser as a preference, nothing else. No keys, no files. Nothing was removed: Classic works exactly as before, and every page keeps its original flow.
        </p>
      </header>
      <ModelSelector where="models" />
      <section className="grid gap-3">
        {ROWS.map((row) => (
          <article key={row.name} className="border border-line px-3 py-3" data-testid={`model-card-${row.name.toLowerCase()}`}>
            <h2 className="font-serif text-2xl">{row.name}</h2>
            <dl className="mt-2 grid gap-1 text-sm sm:grid-cols-[8rem_1fr]">
              <dt className="font-mono text-xs text-muted">Makes</dt>
              <dd>{row.makes}</dd>
              <dt className="font-mono text-xs text-muted">Checked by</dt>
              <dd>{row.checks}</dd>
              <dt className="font-mono text-xs text-muted">Trusts</dt>
              <dd>{row.trusts}</dd>
              <dt className="font-mono text-xs text-muted">Costs</dt>
              <dd>{row.costs}</dd>
              <dt className="font-mono text-xs text-muted">Gives you</dt>
              <dd>{row.gives}</dd>
            </dl>
          </article>
        ))}
      </section>
      <section className="border border-line bg-surface px-3 py-3 text-sm">
        <h2 className="font-serif text-2xl">What none of them claim</h2>
        <ul className="mt-2 list-disc pl-5">
          <li>No model proves which hardware ran, and none uses a quantum random source.</li>
          <li>A category-5 trust root is a signed file. When it is announced on the witness topic 0.0.11384804, a check reads the owner fingerprint from the ledger and says "ledger-pinned". Only that topic's key holders (Q-VITRN desks) can write there, so ledger-pinned means a Q-VITRN desk announced that owner. A trust root that was never announced needs its owner fingerprint by another path.</li>
          <li>The account that pays for a classic seal is still a classical Hedera account.</li>
          <li>Hedera testnet only. Test QVUSD is not money. No independent audit yet.</li>
        </ul>
      </section>
      <p className="text-sm">
        Use the selector on <Link to="/seal" className="underline">Seal</Link>, <Link to="/verify" className="underline">Verify</Link>, <Link to="/vault" className="underline">Vault</Link>,{" "}
        <Link to="/recovery" className="underline">Recovery</Link>, <Link to="/action-guard" className="underline">Action Guard</Link>, <Link to="/stamp" className="underline">Stamp</Link>, and{" "}
        <Link to="/check" className="underline">Check</Link>. For Hybrid on any page, give the sequence of a classic seal that is already on the ledger.
      </p>
    </main>
  );
}
