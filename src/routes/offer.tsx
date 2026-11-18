import { createFileRoute, Link } from "@tanstack/react-router";
import { MidnightRoute } from "@/components/qvitrn/midnight-route";
import { TOKEN_ID, TOPIC_ID } from "@/lib/qvitrn/constants";
import { QuickRun } from "@/components/qvitrn/quick-run";

export const Route = createFileRoute("/offer")({ component: function MidnightGated() {
    return <MidnightRoute kind="offer"><Offer /></MidnightRoute>;
  } });

const forSale = [
  { name: "Document stamp", price: "1 QVUSD", note: "You keep the text. The topic stores SHA-384 of it." },
  { name: "Batch seal", price: "1 QVUSD", note: "Up to 32 lines, one root, one message." },
  { name: "Fixed circuit", price: "1 QVUSD", note: "Bell, Deutsch, triangle, GHZ. The operator recomputes it." },
  { name: "Caller", price: "1 QVUSD (cap)", note: "POST /api/mcp. A gross above 1,000,000 micro-USD (1 QVUSD) is refused." },
];

const free = ["Check a seal", "Account timeline", "Key card", "Readiness", "The books and the path"];

const notSold = [
  "A dollar. QVUSD is a testnet token on " + TOKEN_ID + ".",
  "A mainnet account, a subscription, or a service-level agreement.",
  "A quantum processor or a folded zero-knowledge proof.",
  "Ingesting a file the server never receives.",
];

function Offer() {
  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col gap-6 px-4 py-10 sm:px-8">
      <Link to="/" className="font-mono text-xs tracking-widest text-muted uppercase">
        Back to the desk
      </Link>
      <h1 className="font-serif text-4xl">What is for sale</h1>
      <QuickRun ids={["offer"]} />
      <p className="text-base leading-relaxed text-muted">
        A business can buy a seal on topic {TOPIC_ID}. Checking it is free, so the other party does not pay to read a
        hash they were given. Nothing below is a customer, a contract, or revenue already taken.
      </p>
      <ul className="flex flex-col gap-3">
        {forSale.map((row) => (
          <li key={row.name} className="ruled bg-paper px-3 py-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-serif text-2xl">{row.name}</h2>
              <span className="font-mono text-sm">{row.price}</span>
            </div>
            <p className="mt-2 text-sm leading-relaxed text-muted">{row.note}</p>
          </li>
        ))}
      </ul>
      <h2 className="font-serif text-2xl">Free, on purpose</h2>
      <ul className="flex flex-col gap-1 text-sm leading-relaxed text-muted">
        {free.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      <h2 className="font-serif text-2xl">Not for sale</h2>
      <ul className="flex flex-col gap-1 text-sm leading-relaxed text-muted">
        {notSold.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      <Link to="/path" className="font-mono text-xs underline decoration-line underline-offset-4">
        The volume path
      </Link>
    </main>
  );
}
