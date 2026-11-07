import { createFileRoute, Link } from "@tanstack/react-router";

export const Route = createFileRoute("/starstream")({ component: Starstream });

const taken = [
  {
    name: "Fold many inputs into one commitment",
    theirs: "Neo folds many constraint systems into one lattice proof.",
    ours: "A batch seal hashes many lines into one SHA-384. One topic message covers the set. Neo is a paper. We do not run it.",
  },
  {
    name: "Private local state",
    theirs: "A folding scheme keeps the witness off the chain.",
    ours: "The document stays in the browser. The topic gets a hash. That is not a zero-knowledge proof.",
  },
  {
    name: "UTXO, spend once",
    theirs: "Starstream is UTXO-based. An output is consumed, not overwritten.",
    ours: "Hedera is account-based. A seal is a log entry. Consume writes a second message that names the sequence. It is not a UTXO move.",
  },
];

const cannot = [
  "Coroutines as a VM primitive. Hedera has no Starstream executor.",
  "Effect handlers. There is no yield into a zkVM.",
  "A Nightstream proof. The proving side is experimental and not on this desk.",
  "Cross-chain execution. The goal is a VM any chain could adopt. Hedera has not adopted it.",
];

function Starstream() {
  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col gap-6 px-4 py-10 sm:px-8">
      <Link to="/" className="font-mono text-xs tracking-widest text-muted uppercase">
        Back to the desk
      </Link>
      <h1 className="font-serif text-4xl">What we took from Starstream</h1>
      <p className="text-base leading-relaxed text-muted">
        Starstream is a language from the Nightstream working group. Coroutines are the primitive. The model is
        UTXO. Folding is native. It is meant to run in a zkVM, on any chain that adopts the VM. Hedera has not. This
        desk does not execute Starstream.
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
      <h2 className="font-serif text-2xl">Not on Hedera</h2>
      <ul className="flex flex-col gap-2 text-sm leading-relaxed text-muted">
        {cannot.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      <p className="text-sm leading-relaxed text-muted">
        The one feature that uses the idea is the batch seal. Many lines, one hash, one message. That is the size
        trick without a folding scheme.
      </p>
      <Link to="/batch" className="font-mono text-xs underline decoration-line underline-offset-4">
        Batch seal
      </Link>
    </main>
  );
}
