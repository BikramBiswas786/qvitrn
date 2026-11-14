import { useState } from "react";
import { rehearsePost } from "@/lib/continuity/post.mjs";

type Report = {
  ok: boolean;
  steps: { id: string; ok: boolean; detail: string }[];
  ms: number;
  status: string;
};

export function PostDesk() {
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState("");

  async function run() {
    setBusy(true);
    setError("");
    await new Promise((resolve) => setTimeout(resolve, 30));
    try {
      setReport((await rehearsePost()) as Report);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "post failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mt-6 border border-line bg-paper p-4" data-testid="post-desk">
      <h2 className="font-serif text-2xl">Send, alias, and calendar sync</h2>
      <p className="mt-2 text-sm leading-relaxed">
        One alias is a hybrid public card plus a separate inbox file. A letter is sealed to both keys and signed with ML-DSA-87. The alias key alone does not open it. A second mailbox file merges by letter id. Two calendars merge by event id, then export as ICS without the subject. Retiring the alias deletes the key in that object. A saved alias key and a saved inbox file together still open a letter sealed before retirement. Not SMTP, not DNS, and not a calendar server.
      </p>
      <button type="button" data-testid="post-run" className="mt-3 min-h-11 bg-seal px-3 font-mono text-xs text-seal-ink disabled:opacity-40" disabled={busy} onClick={run}>
        {busy ? "Running the post…" : "Run send, sync, and calendar merge"}
      </button>
      {error ? <p className="mt-3 text-sm">{error}</p> : null}
      {report ? (
        <>
          <p className="mt-3 text-sm" data-testid="post-status" role="status">
            {report.status}
          </p>
          <ul className="mt-3 divide-y divide-line border border-line" data-testid="post-steps">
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
