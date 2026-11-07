import { createFileRoute, Link } from "@tanstack/react-router";

export const Route = createFileRoute("/papers")({ component: Papers });

const docs = [
  {
    title: "Guidebook",
    file: "/papers/guidebook.pdf",
    note: "What the desk is, why a public log matters, and how to use every page. Written so a first test does not need a developer.",
  },
  {
    title: "Whitepaper",
    file: "/papers/whitepaper.pdf",
    note: "The long explanation: hashes, lattice signatures, the topic, the ten stages, the hardware counts, and the limits. For a student or a developer.",
  },
  {
    title: "Ledger",
    file: "/papers/ledger.xlsx",
    note: "Every topic message, the ten stages, the accounts, and the two IBM jobs. No private keys.",
  },
];

function Papers() {
  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col gap-6 px-4 py-10 sm:px-8">
      <Link to="/" className="font-mono text-xs tracking-widest text-muted uppercase">
        Back to the desk
      </Link>
      <h1 className="font-serif text-4xl">Papers</h1>
      <p className="text-base leading-relaxed text-muted">
        Two documents and one spreadsheet. They describe the desk as it is. They are not a prospectus.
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
              {doc.file.endsWith(".xlsx") ? "Open the spreadsheet" : "Open the PDF"}
            </a>
          </li>
        ))}
      </ul>
    </main>
  );
}
