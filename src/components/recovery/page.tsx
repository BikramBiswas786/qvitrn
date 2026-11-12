import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { legacyLostKey, rehearse } from "@/lib/continuity/envelope.mjs";

type Report = Awaited<ReturnType<typeof rehearse>>;

export function RecoveryPage() {
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState("");
  const lost = legacyLostKey();

  async function runLab() {
    setBusy(true);
    setError("");
    try {
      setReport(await rehearse("synthetic-canary-qvitrn"));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "the lab failed closed");
    } finally {
      setBusy(false);
    }
  }

  function downloadBundle() {
    if (!report) return;
    const blob = new Blob([JSON.stringify(report.bundle, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "qv-key-continuity-bundle.json";
    anchor.click();
    URL.revokeObjectURL(url);
  }

  function downloadReport() {
    if (!report) return;
    const body = {
      type: "qv-continuity-test-report@1",
      synthetic: true,
      environment: "browser-synthetic",
      liveProvider: false,
      network: false,
      generatedAt: new Date().toISOString(),
      steps: report.steps,
      gates: report.gates,
      passed: report.steps.filter((step) => step.ok).length,
      failed: report.steps.filter((step) => !step.ok).length,
    };
    const blob = new Blob([JSON.stringify(body, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "continuity-test-report.json";
    anchor.click();
    URL.revokeObjectURL(url);
  }

  return (
    <main className="mx-auto max-w-5xl px-4 pt-20 pb-16 lg:px-8 lg:pt-12">
      <p className="font-mono text-xs tracking-widest text-seal uppercase">
        Live demo — crypto operations run locally — synthetic files / testnet only
      </p>
      <h1 className="mt-2 font-serif text-4xl">Recovery readiness lab</h1>
      <p className="mt-2 max-w-2xl text-lg leading-snug">
        SIMULATED PILOT — TESTNET CREDITS ARE NOT MONEY — NO CUSTOMER. This tab creates a synthetic file, seals it, and recovers the file key with 2 of 3 shares. It is a one-tab rehearsal. Three accounts in this profile are not three guardians.
      </p>
      <p className="mt-3 font-mono text-xs">
        Environment: synthetic. Live provider: none.{" "}
        <Link to="/action-guard" className="underline decoration-line underline-offset-4">
          Action Guard
        </Link>
      </p>
      <p className="mt-4 border border-line bg-surface px-3 py-2 text-sm">{lost.detail}</p>
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" className="min-h-11 border border-ink bg-ink px-3 font-mono text-xs text-paper disabled:opacity-40" disabled={busy} onClick={runLab}>
          {busy ? "Running local crypto…" : "Run the synthetic recovery"}
        </button>
        <button type="button" className="min-h-11 border border-line px-3 font-mono text-xs" disabled={!report} onClick={downloadBundle}>
          Download offline bundle
        </button>
        <button type="button" className="min-h-11 border border-line px-3 font-mono text-xs" disabled={!report} onClick={downloadReport}>
          Download this run's report
        </button>
        <button
          type="button"
          className="min-h-11 border border-line px-3 font-mono text-xs"
          onClick={() => {
            if (!window.confirm("This deletes only the lab result in this tab. It does not touch wallet keys or vault files.")) return;
            setReport(null);
            setError("");
          }}
        >
          Reset lab state
        </button>
      </div>
      {error && <p className="mt-3 font-mono text-xs text-seal">{error}</p>}
      {report && (
        <section className="mt-6">
          <h2 className="font-serif text-2xl">This run</h2>
          <p className="mt-2 font-mono text-xs text-muted">
            {report.steps.filter((step) => step.ok).length} passed, {report.steps.filter((step) => !step.ok).length} failed. Network used: no. One tab: yes.
          </p>
          <ul className="mt-3 divide-y divide-line border border-line">
            {report.steps.map((step) => (
              <li key={step.id} className="flex items-center justify-between gap-3 px-3 py-2 font-mono text-xs">
                <span>{step.id}</span>
                <span>
                  {step.actual} · {step.ok ? "pass" : "fail"}
                </span>
              </li>
            ))}
          </ul>
          <ul className="mt-4 divide-y divide-line border border-line">
            {report.gates.map((gate) => (
              <li key={gate.id} className="px-3 py-2">
                <span className="font-mono text-xs">
                  {gate.id} · {gate.result}
                </span>
                <span className="mt-1 block text-sm text-muted">{gate.evidence}</span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-sm text-muted">
            Verify the download with the site closed: node src/lib/continuity/verify-bundle.mjs qv-key-continuity-bundle.json. The anchor is a local hash. It does not store the file.
          </p>
        </section>
      )}
    </main>
  );
}
