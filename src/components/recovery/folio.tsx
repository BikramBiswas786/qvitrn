import { useState } from "react";
import { rehearseFolio } from "@/lib/continuity/folio.mjs";

const compared = [
  ["Contacts", "Typical approach: a hosted address book.", "Each field is a hash. Showing the name does not show the handle."],
  ["Calendar", "Typical approach: invitations and recurrences on a server.", "Only the time is public. The subject is sealed and padded, all in a file you hold."],
  ["Drive", "Typical approach: encrypted files hosted by a provider.", "The folio keeps a SHA-512 digest while the bytes stay with you."],
  ["Archive", "Typical approach: a compliance store on a vendor's servers.", "Two ordered labels sit under the same category-5 pair, so rewriting either one breaks the check."],
  ["Hide a field", "Typical approach: share the whole record or nothing.", "Hide any card and it still proves it belongs. Our own redaction format."],
  ["Attest a document", "Typical approach: mint a token on a chain.", "The digest sits under ML-DSA-87 and SLH-DSA-SHA2-256f. No token and no chain needed."],
  ["Helper check-in", "Typical approach: ping every helper's device daily.", "A local freshness window. A stale answer fails, with zero network calls."],
  ["Visual mark", "Typical approach: a picture hash of a seed.", "An 8×8 glyph drawn from the SHA-512 root, our own design."],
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
        A whole groupware suite folded into one object: contacts, a sealed time slot, a file digest, and an archive, all under one ML-DSA-87 and one SLH-DSA-SHA2-256f pair. A freshness window replaces the daily ping. Want mailbox, calendar, alias, and login? They're two desks down.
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
