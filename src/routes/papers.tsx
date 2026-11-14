import { createFileRoute, Link } from "@tanstack/react-router";

export const Route = createFileRoute("/papers")({ component: Papers });

const docs = [
  {
    title: "Guidebook",
    file: "/papers/guidebook.pdf",
    note: "Go from zero to a verified seal. A plain-language manual for every page and button: stamp, batch, rollup, check, consume, stages, fault, readiness, and a full testing walkthrough. Explains what the desk is doing, why a public log matters, and why blockchains need a lattice seal.",
  },
  {
    title: "Whitepaper",
    file: "/papers/whitepaper.pdf",
    note: "Why the seal holds, with the evidence. The scientific companion for evaluators, students and developers: hashes, SHA-384, Merkle trees, classical signatures, Shor and Grover, lattices and ML-DSA (FIPS 204), Hedera HCS/HTS, all ten stages with evidence, threat model, limits, and references. About one hundred pages.",
  },
];

function Papers() {
  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col gap-6 px-4 py-10 sm:px-8">
      <Link to="/" className="font-mono text-xs tracking-widest text-muted uppercase">
        Back to the desk
      </Link>
      <h1 className="font-serif text-4xl">The full story, in two papers</h1>
      <p className="text-base leading-relaxed text-muted">
        Everything you need to evaluate Q-VITRN: the hands-on guidebook and the evidence-backed whitepaper. Both describe the desk exactly as it runs today on Hedera testnet, with every claim tied to a public record. They are not a prospectus.
      </p>
      <ul className="flex flex-col gap-3">
        {docs.map((doc) => (
          <li key={doc.title} className="ruled bg-paper px-3 py-3">
            <h2 className="font-serif text-2xl">{doc.title}</h2>
            <p className="mt-2 text-sm leading-relaxed text-muted">{doc.note}</p>
            <a
              href={doc.file}
              className="mt-3 inline-block font-mono text-xs underline decoration-line underline-offset-4"
              target="_blank"
              rel="noreferrer"
            >
              Open the PDF
            </a>
          </li>
        ))}
      </ul>
    </main>
  );
}
