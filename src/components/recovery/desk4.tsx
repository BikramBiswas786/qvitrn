import { useState } from "react";
import { rehearseDesk4 } from "@/lib/continuity/desk4.mjs";

const compared = [
  ["Aionda mailbox", "A hosted inbox.", "The subject is sealed to one hybrid key. A copied pack does not contain it. There is no relay."],
  ["Aionda calendar", "Invitations on their server.", "The time is public. Overlapping answers conflict here. The subject stays sealed."],
  ["Aionda alias", "A hosted disposable address.", "The alias is a hash. A retired alias refuses the next drop. No DNS."],
  ["H33 and Zentity login", "An identity stack, or OIDC.", "One ML-DSA-87 answer to a fresh challenge. No password leaves this page."],
] as const;

type Report = {
  ok: boolean;
  steps: { id: string; ok: boolean; detail: string }[];
  ms: number;
  status: string;
};

export function LocalDesk() {
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState("");

  async function run() {
    setBusy(true);
    setError("");
    await new Promise((resolve) => setTimeout(resolve, 30));
    try {
      setReport((await rehearseDesk4()) as Report);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "desk failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mt-6 border border-line bg-paper p-4" data-testid="local-desk">
      <h2 className="font-serif text-2xl">Mailbox, calendar, alias, login</h2>
      <p className="mt-2 text-sm leading-relaxed">
        These four run in this browser under one ML-DSA-87 and one SLH-DSA-SHA2-256f. A letter is one sealed file. The send desk above seals to an alias card and syncs two mailbox files. This one does not. The login head moves with the verifier. Merging the head file makes the old proof fail on that copy. A copy that never receives the new head can still accept it until you merge. Not SMTP, not a calendar server, not DNS, and not OIDC.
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
      <button type="button" data-testid="desk4-run" className="mt-3 min-h-11 bg-seal px-3 font-mono text-xs text-seal-ink disabled:opacity-40" disabled={busy} onClick={run}>
        {busy ? "Running the desk…" : "Run mailbox, calendar, alias, and login"}
      </button>
      {error ? <p className="mt-3 text-sm">{error}</p> : null}
      {report ? (
        <>
          <p className="mt-3 text-sm" data-testid="desk4-status" role="status">
            {report.status}
          </p>
          <ul className="mt-3 divide-y divide-line border border-line" data-testid="desk4-steps">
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
