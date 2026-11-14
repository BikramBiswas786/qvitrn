import { createFileRoute, Link } from "@tanstack/react-router";

export const Route = createFileRoute("/borrowed")({ component: Borrowed });

const taken = [
  {
    name: "Fold many inputs into one commitment",
    theirs: "Published research on lattice folding compresses many constraint systems into one proof.",
    ours: "A batch seal hashes many lines into one SHA-384, so one topic message covers the whole set. We borrowed the size idea; we don't run a folding scheme.",
  },
  {
    name: "Keep private state local",
    theirs: "Research on folding-based virtual machines keeps the witness off the chain.",
    ours: "Your document stays in the browser and the topic gets a hash. That's a commitment, not a zero-knowledge proof.",
  },
  {
    name: "Spend once",
    theirs: "UTXO-style designs consume an output instead of overwriting it.",
    ours: "Hedera is account-based and a seal is a log entry, so Consume writes a second message naming the sequence. Spend-once behavior without a UTXO move.",
  },
];

const cannot = [
  "Coroutines as a VM primitive. Hedera has no such executor.",
  "Effect handlers that yield into a zkVM.",
  "A folded zero-knowledge proof. That proving work is still experimental research and isn't on this desk.",
  "Cross-chain execution through a shared VM. Hedera hasn't adopted one.",
];

function Borrowed() {
  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col gap-6 px-4 py-10 sm:px-8">
      <Link to="/" className="font-mono text-xs tracking-widest text-muted uppercase">
        Back to the desk
      </Link>
      <h1 className="font-serif text-4xl">Ideas we borrowed, and what we built with them</h1>
      <p className="text-base leading-relaxed text-muted">
        Some of the desk's best moves come from published research on folding schemes, coroutine-based virtual
        machines, and spend-once ledgers. Here's what we took, how we rebuilt it for Hedera, and what stays out of
        reach on this ledger today.
      </p>
      <ul className="flex flex-col gap-3">
        {taken.map((row) => (
          <li key={row.name} className="ruled bg-paper px-3 py-3">
            <h2 className="font-serif text-xl">{row.name}</h2>
            <p className="mt-2 text-sm leading-relaxed text-ink">{row.theirs}</p>
            <p className="mt-1 text-sm leading-relaxed text-muted">{row.ours}</p>
          </li>
        ))}
      </ul>
      <h2 className="font-serif text-2xl">Not on Hedera (yet)</h2>
      <ul className="flex flex-col gap-2 text-sm leading-relaxed text-muted">
        {cannot.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      <p className="text-sm leading-relaxed text-muted">
        Where the idea pays off today is the batch seal: many lines, one hash, one message. You get the size win
        without a folding scheme.
      </p>
      <Link to="/batch" className="font-mono text-xs underline decoration-line underline-offset-4">
        Try the batch seal
      </Link>
    </main>
  );
}
