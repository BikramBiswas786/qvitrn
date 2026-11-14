import { useState } from "react";
import { rehearseServiceDesk } from "@/lib/continuity/servicedesk.mjs";

const compared = [
  ["Hold check", "Typical approach: a daily network ping asking whether the helper still has the share.", "A challenge answer proves it without returning the share, and a reused challenge fails."],
  ["Reshare", "Typical approach: swap out a helper who goes quiet.", "A new pack keeps the note, and the old strip stops opening."],
  ["Air-gap transfer", "Typical approach: a stream of animated codes.", "One compact frame of 120 characters or less. Easy to scan, easy to type."],
  ["Disposable drop", "Typical approach: a hosted throwaway address.", "A padded drop under a fresh hybrid wrap. Retire it and the next drop is refused."],
  ["Agent permit", "Typical approach: an agent that can move money with approval.", "The permit can neither read nor spend. Your note stays yours."],
  ["Helper ticket", "Typical approach: a login token or an on-chain badge.", "A ticket names exactly one helper and keeps the note hidden."],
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
        Four services that usually come as four separate subscriptions, here in one click and in your browser: a hold check, a reshare, one air-gap frame, and a disposable sealed drop. The agent permit cannot open the note.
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
