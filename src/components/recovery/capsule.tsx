import { useState } from "react";
import { rehearseCapsule } from "@/lib/continuity/capsule.mjs";

type Report = {
  ok: boolean;
  steps: { id: string; ok: boolean; detail: string }[];
  ms: number;
  status: string;
  sample?: string;
};

export function CapsuleDesk() {
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState("");

  async function run() {
    setBusy(true);
    setError("");
    await new Promise((resolve) => setTimeout(resolve, 30));
    try {
      setReport((await rehearseCapsule()) as Report);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "capsule failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mt-6 border border-line bg-paper p-4" data-testid="capsule-desk">
      <h2 className="font-serif text-2xl">Two-level share capsule</h2>
      <p className="mt-2 text-sm leading-relaxed">
        Split a secret two levels deep: 2 of 3 groups, then 2 of 3 shares inside each group. Every share is a line of short 4-letter words. Each word checks all 8 bits of its byte, and each line ends in a 4-byte check over its group label, member label, and share bytes, so a typo or a swapped label shows up before you combine anything. Lines also travel as drip frames. Lose the first frames and the line still comes back from the rest. One ML-DSA-87 and one SLH-DSA-SHA2-256f signature cover the share list, labels included, plus a salted check value that turns down a combine that doesn't give back the dealt secret. Drip frames carry an 8-byte check each. The Shamir math comes from an open-source package with its own published audits. Next hardening: an independent review of this app.
      </p>
      <button type="button" data-testid="capsule-run" className="mt-3 min-h-11 bg-seal px-3 font-mono text-xs text-seal-ink disabled:opacity-40" disabled={busy} onClick={run}>
        {busy ? "Running the capsule…" : "Run the two-level capsule"}
      </button>
      {error ? <p className="mt-3 text-sm">{error}</p> : null}
      {report ? (
        <>
          <p className="mt-3 text-sm" data-testid="capsule-status" role="status">
            {report.status}
          </p>
          {report.sample ? <p className="mt-2 break-all font-mono text-xs text-muted">{report.sample}</p> : null}
          <ul className="mt-3 divide-y divide-line border border-line" data-testid="capsule-steps">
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
