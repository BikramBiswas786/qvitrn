import { useState } from "react";
import { rehearseServiceDesk } from "@/lib/continuity/servicedesk.mjs";

const compared = [
  ["DeRec verify", "A daily network ping that the helper still stores the share.", "A challenge answer. The share is not returned. A reused challenge fails. Not their messages."],
  ["DeRec reshare", "Replace helpers when one goes quiet.", "A new pack keeps the note. The old strip no longer opens."],
  ["SeedTool QR", "Animated codes for a UR share.", "One frame, at most 120 characters. Not a UR and not an animation."],
  ["Aionda alias", "Hosted disposable addresses, mailbox, calendar, drive.", "A padded drop under a fresh hybrid wrap. Retiring it refuses the next drop. Not a mailbox."],
  ["FAME agent", "An agent can move a payment only with the member.", "The permit cannot read and cannot spend. This is not a payment."],
  ["H33 attest", "A soulbound login and a document token.", "A ticket names one helper and hides the note. Not a token and not a login."],
] as const;

type Report = {
  ok: boolean;
  steps: { id: string; ok: boolean; detail: string }[];
  ms: number;
  status: string;
};

export function ServiceDesk() {
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState("");

  async function run() {
    setBusy(true);
    setError("");
    await new Promise((resolve) => setTimeout(resolve, 30));
    try {
      setReport((await rehearseServiceDesk()) as Report);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "service desk failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mt-6 border border-line bg-paper p-4" data-testid="service-desk">
      <h2 className="font-serif text-2xl">Service desk</h2>
      <p className="mt-2 text-sm leading-relaxed">
        Four services those products sell separately, run in this browser. A hold check, a reshare, one air-gap frame, and a disposable sealed drop. The agent permit cannot open the note. None of this is their mailbox, their calendar, their hosted alias, or their identity login.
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
      <button type="button" data-testid="service-run" className="mt-3 min-h-11 bg-seal px-3 font-mono text-xs text-seal-ink disabled:opacity-40" disabled={busy} onClick={run}>
        {busy ? "Running service desk…" : "Run the service desk"}
      </button>
      {error ? <p className="mt-3 text-sm">{error}</p> : null}
      {report ? (
        <>
          <p className="mt-3 text-sm" data-testid="service-status" role="status">
            {report.status} {report.ms} ms.
          </p>
          <ul className="mt-3 divide-y divide-line border border-line" data-testid="service-steps">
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
