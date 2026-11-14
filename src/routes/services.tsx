import { createFileRoute, Link } from "@tanstack/react-router";
import { TOKEN_ID, TOOLS, TOPIC_ID } from "@/lib/qvitrn/constants";
import { formatMicroUsd, quoteRoyalty } from "@/lib/qvitrn/royalty";

export const Route = createFileRoute("/services")({ component: Services });

const rows = [
  ...TOOLS.map((tool) => {
    const quote = quoteRoyalty(tool.units, tool.rateMicroUsd);
    return {
      name: tool.label,
      where: "Desk",
      to: "/" as const,
      price: quote.ok ? "1 QVUSD" : "—",
      note: "Fixed circuit. The operator recomputes it. Not a quantum processor.",
    };
  }),
  {
    name: "Document stamp",
    where: "Stamp",
    to: "/stamp" as const,
    price: "1 QVUSD",
    note: "You keep the text. The topic stores SHA-384 of it, signed with ML-DSA-65. The other party checks it free.",
  },
  {
    name: "Check a seal",
    where: "Check",
    to: "/check" as const,
    price: "Free",
    note: "Paste the document or its SHA-384. A match is a digest on the topic, not a quantum result.",
  },
  {
    name: "Account timeline",
    where: "Timeline",
    to: "/timeline" as const,
    price: "Free",
    note: "Seals on the topic that name an account. Latest 25 messages.",
  },
  {
    name: "Key card",
    where: "Card",
    to: "/card" as const,
    price: "Free",
    note: "Cut an ML-DSA-65 key in the browser. The secret stays on the page.",
  },
  {
    name: "Caller",
    where: "Build",
    to: "/build" as const,
    price: "1 QVUSD (cap)",
    note: "POST /api/mcp. Tools: record_job, verify_job, get_job, quote, submit_job. Job receipt is 1 QVUSD via /job. Does not mint.",
  },
  {
    name: "Job receipt",
    where: "Job",
    to: "/job" as const,
    price: "1 QVUSD",
    note: "MCP record_job anchors the hash. Pay 1 QVUSD from a non-desk key via /api/job. Operator never signs.",
  },
  {
    name: "Category-5 list",
    where: "Batch",
    to: "/batch" as const,
    price: "Not sold",
    note: "One ML-DSA-87 and one SLH-DSA-SHA2-256f over a SHA-512 list. The same local seal is on Batch, Stamp, and Check. It does not replace the ML-DSA-65 topic stamp.",
  },
  {
    name: "Local mailbox, calendar, alias, login",
    where: "Recovery",
    to: "/recovery" as const,
    price: "Not sold",
    note: "Mail, name lookup, and sign-in endpoints run on 127.0.0.1 in the node test, never the public internet. Logins carry a selective-disclosure token under ML-DSA-87. Recovery needs pad, beacon, and witness together. Free to try. Not audited yet. The paid topic stamp stays ML-DSA-65.",
  },
  {
    name: "Claimant binding and lattice note",
    where: "Recovery",
    to: "/vault" as const,
    price: "Not sold",
    note: "A guardian wraps a share only to an owner-signed ML-KEM key. Revocation deals a new epoch. The lattice note is qv-vault@4 and does not open a .qvault.",
  },
];

function Services() {
  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col gap-6 px-4 py-10 sm:px-8">
      <Link to="/" className="font-mono text-xs tracking-widest text-muted uppercase">
        Back to the desk
      </Link>
      <h1 className="font-serif text-4xl">Issue a seal for 1 QVUSD. Anyone checks it free.</h1>
      <p className="text-base leading-relaxed text-muted">
        You pay 1 QVUSD of test credit to issue a seal. Anyone can check it free. Nothing on this page is a dollar invoice.
        The operator pays the testnet network fee and stops when the reserve falls under 5 ℏ or the topic is busy. Token{" "}
        {TOKEN_ID} has 0 decimals. The desk named that unit micro-USD. The name is not a dollar that anyone collects. Topic{" "}
        {TOPIC_ID}.
      </p>
      <ul className="flex flex-col gap-3">
        {rows.map((row) => (
          <li key={row.name} className="ruled bg-paper px-3 py-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-serif text-2xl">{row.name}</h2>
              <span className="font-mono text-sm">{row.price}</span>
            </div>
            <p className="mt-2 text-sm leading-relaxed text-muted">{row.note}</p>
            <Link to={row.to} className="mt-2 inline-block font-mono text-xs underline decoration-line underline-offset-4">
              {row.where}
            </Link>
          </li>
        ))}
      </ul>
      <h2 className="font-serif text-2xl">Not for service</h2>
      <ul className="flex flex-col gap-2 text-sm leading-relaxed text-muted">
        <li>A quantum processor, a blind computation, or a Starstream proof.</li>
        <li>Ingesting a genome, an order book, or any file the server never receives.</li>
        <li>A dollar stablecoin, a mainnet settlement, or $4.32 million a day.</li>
        <li>An ML-DSA account key. Hedera accounts here are still ECDSA. The lattice check happens before the operator submits.</li>
      </ul>
    </main>
  );
}
