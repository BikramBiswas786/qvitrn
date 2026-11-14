import { createFileRoute, Link } from "@tanstack/react-router";

export const Route = createFileRoute("/field")({ component: Field });

const rows = [
  {
    name: "Random-number oracles",
    who: "Quantum random-number feeds",
    does: "Feed a contract a number from a quantum device or a quantum-themed source.",
    doesNot: "Sign anything. A random number is not an identity, and it does not seal a document.",
  },
  {
    name: "Native post-quantum chains",
    who: "Chains with post-quantum accounts",
    does: "Put ML-DSA or a hash-based signature on the account itself.",
    doesNot: "Run on Hedera. Hedera’s account key is still ECDSA or Ed25519. A user key of that kind is aimed at 2027.",
  },
  {
    name: "Themed tokens and shields",
    who: "Quantum-branded tokens and toolkits",
    does: "Name the threat and sell a token or a badge.",
    doesNot: "Fit a 3,309-byte ML-DSA-65 signature into a 1,024-byte consensus message, or let a stranger re-check the hash for free.",
  },
];

function Field() {
  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col gap-6 px-4 py-10 sm:px-8">
      <Link to="/" className="font-mono text-xs tracking-widest text-muted uppercase">
        Back to the desk
      </Link>
      <h1 className="font-serif text-4xl">The field</h1>
      <p className="text-base leading-relaxed text-muted">
        Other projects already use the word quantum. They do not do this. Hedera will not take an ML-DSA signature as
        an account key until about 2027, and a consensus message stops at 1,024 bytes. This desk verifies the full
        lattice signature on an ordinary machine, writes only the SHA-384, and lets anyone check the hash later.
      </p>
      <ul className="flex flex-col gap-3">
        {rows.map((row) => (
          <li key={row.name} className="ruled bg-paper px-3 py-3">
            <h2 className="font-serif text-2xl">{row.name}</h2>
            <p className="mt-1 font-mono text-xs text-muted">{row.who}</p>
            <p className="mt-2 text-sm leading-relaxed text-ink">{row.does}</p>
            <p className="mt-1 text-sm leading-relaxed text-muted">{row.doesNot}</p>
          </li>
        ))}
      </ul>
      <p className="text-sm leading-relaxed text-muted">
        The three-qubit circuit on the desk is a check, not a processor. It is not what the field is missing.
      </p>
    </main>
  );
}
