import { useState } from "react";
import { rehearseIdentity } from "@/lib/continuity/identity.mjs";

type Report = {
  ok: boolean;
  steps: { id: string; ok: boolean; detail: string }[];
  ms: number;
  status: string;
};

export function IdentityDesk() {
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState("");

  async function run() {
    setBusy(true);
    setError("");
    await new Promise((resolve) => setTimeout(resolve, 30));
    try {
      setReport((await rehearseIdentity()) as Report);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "identity failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mt-6 border border-line bg-paper p-4" data-testid="identity-desk">
      <h2 className="font-serif text-2xl">Selective disclosure login</h2>
      <p className="mt-2 text-sm leading-relaxed">
        The issuer signs the claim root with ML-DSA-87 and SLH-DSA-SHA2-256f. The holder reveals one claim and keeps the other off the presentation. The proof names one verifier and the challenge that verifier issued. A different verifier refuses it. The verifier object is not enough. Accept needs the login head file. A copy that loads the updated head refuses the spent nonce immediately. A head file saved before the spend can still accept until it is replaced, or until the proof is 60 seconds old. Not OIDC, not SD-JWT, and not FHE.
      </p>
      <button type="button" data-testid="identity-run" className="mt-3 min-h-11 bg-seal px-3 font-mono text-xs text-seal-ink disabled:opacity-40" disabled={busy} onClick={run}>
        {busy ? "Running the login…" : "Run selective disclosure"}
      </button>
      {error ? <p className="mt-3 text-sm">{error}</p> : null}
      {report ? (
        <>
          <p className="mt-3 text-sm" data-testid="identity-status" role="status">
            {report.status}
          </p>
          <ul className="mt-3 divide-y divide-line border border-line" data-testid="identity-steps">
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
