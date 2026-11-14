import { useState } from "react";
import { rehearseFolio } from "@/lib/continuity/folio.mjs";

const compared = [
  ["Aionda contacts", "A hosted address book.", "Each field is a hash. Showing the name does not show the handle."],
  ["Aionda calendar", "Invitations, recurrences, and a server.", "The time is public. The subject is sealed and padded. Not a calendar server."],
  ["Aionda drive", "Hosted encrypted files.", "The folio keeps a SHA-512 digest. The bytes stay here."],
  ["Aionda archive", "A compliant store on their servers.", "Two ordered labels sit under the same category-5 pair. Rewriting one fails."],
  ["Envelope elision", "Gordian elision in dCBOR.", "An elided card still proves inclusion. This is not their document format."],
  ["H33 attest", "An on-chain document token.", "The digest is under ML-DSA-87 and SLH-DSA-SHA2-256f. There is no chain."],
  ["DeRec daily check", "A ping to each helper's device.", "A local window. A stale answer fails. There is no network call."],
  ["SeedTool mark", "LifeHash of a seed.", "An 8 by 8 mark from the SHA-512 root. Not their algorithm."],
] as const;

type Report = {
  ok: boolean;
  steps: { id: string; ok: boolean; detail: string }[];
  ms: number;
  glyph: string[];
  status: string;
};

export function FolioDesk() {
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState("");

  async function run() {
    setBusy(true);
    setError("");
    await new Promise((resolve) => setTimeout(resolve, 30));
    try {
      setReport((await rehearseFolio()) as Report);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "folio failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mt-6 border border-line bg-paper p-4" data-testid="folio-desk">
      <h2 className="font-serif text-2xl">Folio</h2>
      <p className="mt-2 text-sm leading-relaxed">
        Their groupware jobs in one object. Contacts, a sealed time slot, a file digest, and an archive, under one ML-DSA-87 and one SLH-DSA-SHA2-256f. A freshness window replaces the daily ping. This is not a mailbox, a calendar server, a hosted drive, or an identity login.
      </p>
      <ul className="mt-3 grid gap-2">
        {compared.map(([name, ahead, here]) => (
          <li key={name} className="border border-line px-3 py-2 text-sm">
            <p className="font-mono text-xs tracking-widest text-muted uppercase">{name}</p>
            <p className="mt-1">{ahead}</p>
            <p className="mt-1 text-muted">{here}</p>
          </li>
        ))}
      </ul>
      <button type="button" data-testid="folio-run" className="mt-3 min-h-11 bg-seal px-3 font-mono text-xs text-seal-ink disabled:opacity-40" disabled={busy} onClick={run}>
        {busy ? "Running folio…" : "Run the folio"}
      </button>
      {error ? <p className="mt-3 text-sm">{error}</p> : null}
      {report ? (
        <>
          <p className="mt-3 text-sm" data-testid="folio-status" role="status">
            {report.status}
          </p>
          <div className="mt-3 grid w-28 grid-cols-8 gap-0.5" data-testid="folio-glyph" aria-hidden="true">
            {report.glyph.flatMap((row, rowIndex) =>
              row.split("").map((bit, colIndex) => <span key={`${rowIndex}-${colIndex}`} className={bit === "1" ? "h-2 bg-ink" : "h-2 bg-line"} />),
            )}
          </div>
          <ul className="mt-3 divide-y divide-line border border-line" data-testid="folio-steps">
            {report.steps.map((step) => (
              <li key={step.id} className="px-3 py-2 font-mono text-xs">
                {step.ok ? "pass" : "fail"} · {step.id}
                <span className="mt-1 block text-muted">{step.detail}</span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  );
}
