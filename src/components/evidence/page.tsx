import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { snapshot } from "@/lib/readiness/snapshot.mjs";

const matrix = [
  ["Anonymous synthetic demo", "Available on this site", "You can run Action Guard and Recovery without a wallet."],
  ["Action Guard", "Local synthetic demo", "Mock provider only. MOCK_STAGED is not a merge."],
  ["Recovery lab", "Local synthetic demo", "Browser crypto on a synthetic file. Not a customer restore."],
  ["File handoff", "Pass", "Public cards and releases move as files. The file text is not in the public pack."],
  ["Three isolated browser profiles", "Pass", "Five persistent browser profiles used separate storage. Secrets did not cross."],
  ["Three-process ceremony", "Pass", "Separate browser processes finished the file-only handoff on one machine. That is not three phones held by three people."],
  ["Vault, seal, testnet desk", "Existing product surface", "Testnet HBAR and QVUSD are not money. A mirror file 404 does not mean the hash is missing."],
  ["Live GitHub check", "Check run only", "A GitHub App can read a public or private repository and publish a check. No merge, no deploy, no secret read. MOCK_STAGED stays on the synthetic desk."],
  ["Independent audit", "Not audited", "A passing self-check is not a third-party review."],
  ["Real customer data", "Not ready", "No named operator, signed scope, or data-handling approval."],
  ["Paid pilot or funding", "Not established", "A rehearsal tenant id is not a customer and not revenue."],
];

const faq = [
  ["What works now?", "A visitor can run the safe Action Guard walkthrough and a synthetic recovery rehearsal in the browser. The lattice desk pages are unchanged."],
  ["What is simulated?", "Repository writes, maintainer identity, dual signatures, and the rehearsal tenant. Testnet credits are not money. There is no customer."],
  ["How does file-key recovery work?", "The file key is separate from the owner's ML-KEM key, a 2-of-3 recovery root, and the signing keys. Two guardian releases reconstruct the root and unwrap the file key locally."],
  ["What if no recovery wrap existed before the key was lost?", "The file cannot be recovered by adding a sidecar later. An anchor does not restore key material or plaintext."],
  ["What does an anchor preserve?", "A commitment to bytes. It does not store the file, the private keys, or the ability to decrypt."],
  ["What are the cryptographic limits?", "Signatures are a one-process demo, labeled SIMULATED_DUAL_SIGNATURE. SLH-DSA-SHA2-128f is not a strength match for ML-DSA-65. ML-KEM does not sign. This is not an audit."],
  ["How would a real pilot start?", "It needs an owner-approved scope, a named operator, a data classification, and a support contact. This page does not collect documents or secrets."],
  ["Where is the test evidence?", "Run the gates on this page or on Recovery. The count is whatever that run executed. Real-world validation stays UNKNOWN."],
];

export function EvidencePage() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [report, setReport] = useState<Awaited<ReturnType<typeof snapshot>> | null>(null);

  async function run() {
    setBusy(true);
    setError("");
    try {
      setReport(await snapshot());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "the gates failed closed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto max-w-5xl px-4 pt-20 pb-16 lg:px-8 lg:pt-12">
      <p className="font-mono text-xs tracking-widest text-seal uppercase">Evidence and diligence · not a funding claim</p>
      <h1 className="mt-2 font-serif text-4xl">What is true today</h1>
      <p className="mt-2 max-w-2xl text-lg leading-snug">
        SIMULATED PILOT — TESTNET CREDITS ARE NOT MONEY — NO CUSTOMER. Public demo means an anonymous synthetic walkthrough. It does not mean a buyer, an audit, or production custody.
      </p>
      <p className="mt-3 font-mono text-xs">
        Status: NOT AUDITED. Customer data: NOT READY. Rehearsal tenant rehearsal-testnet-local is a local label, not an account on a public ledger.
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" className="min-h-11 border border-ink bg-ink px-3 font-mono text-xs text-paper disabled:opacity-40" disabled={busy} onClick={run}>
          {busy ? "Running local gates…" : "Run the gates in this browser"}
        </button>
        <Link to="/action-guard" className="inline-flex min-h-11 items-center border border-line px-3 font-mono text-xs">
          Safe walkthrough
        </Link>
        <Link to="/recovery" className="inline-flex min-h-11 items-center border border-line px-3 font-mono text-xs">
          Recovery lab
        </Link>
      </div>
      {error && <p className="mt-3 font-mono text-xs text-seal">{error}</p>}
      {report && (
        <section className="mt-6">
          <h2 className="font-serif text-2xl">This browser run</h2>
          <p className="mt-2 font-mono text-xs text-muted">
            {report.generatedAt} · {report.runner} · {report.passed} passed · {report.failed} failed · paid pilot {String(report.paidPilot)} · devices proven {String(report.provenIndependentDevices)}
          </p>
          <ul className="mt-3 divide-y divide-line border border-line">
            {report.gates.map((gate) => (
              <li key={gate.id} className="px-3 py-2">
                <span className="font-mono text-xs">
                  {gate.id} · {gate.result}
                </span>
                <span className="mt-1 block text-sm text-muted">{gate.evidence}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="mt-8">
        <h2 className="font-serif text-2xl">Status</h2>
        <ul className="mt-3 divide-y divide-line border border-line">
          {matrix.map(([name, state, note]) => (
            <li key={name} className="px-3 py-3">
              <span className="font-serif text-xl">{name}</span>
              <span className="mt-1 block font-mono text-xs text-seal">{state}</span>
              <span className="mt-1 block text-sm text-muted">{note}</span>
            </li>
          ))}
        </ul>
      </section>
      <section className="mt-8 max-w-3xl">
        <h2 className="font-serif text-2xl">Key lifecycle</h2>
        <p className="mt-2 text-sm">
          A new synthetic file gets a fresh DEK. The owner wraps it with ML-KEM. A separate recovery root is split 2-of-3 and each share is wrapped to a guardian public key. Rotating the owner key rewraps the same DEK and leaves the ciphertext digest unchanged. If the DEK may be compromised, the remedy is a new DEK and a new ciphertext. Old copies cannot be recalled. Signing keys do not decrypt the file. Lost vault material with no earlier wrap stays lost.
        </p>
        <h2 className="mt-6 font-serif text-2xl">Threats this demo does not close</h2>
        <p className="mt-2 text-sm">
          A compromised browser sees the keys it generates. One operator holding three guardian files is not three guardians. A malicious maintainer is only rehearsed as a named fixture. Dependency compromise, a missing mirror, and a break of ML-KEM confidentiality are out of scope. There is no RFC 3161 timestamp. Hash-based and lattice signatures here share one process.
        </p>
        <h2 className="mt-6 font-serif text-2xl">Pilot template, blank</h2>
        <p className="mt-2 text-sm">
          Proposed scope, data class, retention, success criteria, and exit steps are not filled in. No logo, invoice, or testimonial belongs here. Support contact is not a form: do not send secrets, private keys, or confidential files to this site. A real pilot stays closed until a named operator and a signed scope exist.
        </p>
        <h2 className="mt-6 font-serif text-2xl">If something goes wrong</h2>
        <p className="mt-2 text-sm">
          Stop the demo, reset lab state in the tab, and do not upload the identity files. A synthetic failure does not page a customer. There is no production on-call because there is no production custody. Escalate a suspected leak of a real key outside this demo to the person who holds that key, not to this page.
        </p>
        <h2 className="mt-6 font-serif text-2xl">Business questions still open</h2>
        <p className="mt-2 text-sm">
          Who would pay, for which document, and instead of what control, is not answered. No market size is stated. No competitive logo wall is stated. Pricing is not offered. Validation stays UNKNOWN until interviews and a signed scope exist.
        </p>
      </section>
      <section className="mt-8">
        <h2 className="font-serif text-2xl">Questions</h2>
        <ul className="mt-3 divide-y divide-line border border-line">
          {faq.map(([q, a]) => (
            <li key={q} className="px-3 py-3">
              <p className="font-serif text-xl">{q}</p>
              <p className="mt-1 text-sm text-muted">{a}</p>
            </li>
          ))}
        </ul>
      </section>
      <p className="mt-6 text-sm text-muted">
        What leaves this browser on these buttons: nothing to a Q-VITRN API. The page itself loads fonts and the application bundle. Downloaded JSON stays on your machine unless you move it.
      </p>
    </main>
  );
}
