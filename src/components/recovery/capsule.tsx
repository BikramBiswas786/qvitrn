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
        2 of 3 groups, and 2 of 3 shares inside a group. Each share is a 4-letter line with a checksum. The line also travels as frames. Dropping the first frames still recovers it when the rest have full rank. The alphabet is not UR and not Bytewords. One ML-DSA-87 and one SLH-DSA-SHA2-256f cover the share hashes. The split uses the Shamir package already in this app. That package publishes Cure53 and Zellic audits. This app did not commission them, and this is not the reviewed C in SSKR.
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
