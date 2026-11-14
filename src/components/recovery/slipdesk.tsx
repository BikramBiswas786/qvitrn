import { useState } from "react";
import { rehearseSlipDesk } from "@/lib/continuity/slipdesk.mjs";

const compared = [
  ["SSKR", "Still ahead on UR, Bytewords, and reviewed C.", "This strip is not a share and not a UR. No curve."],
  ["AlgoFAME", "A live payment account. Guardians restore access and cannot spend. X25519 + ML-KEM-768. No byte spec was published.", "This release cannot spend because it is not a payment. The wrap is ML-KEM-1024 + P-384 + X25519."],
  ["FAME paper", "Pairing attribute-based encryption from 2017. A different FAME. Not post-quantum.", "Not implemented. Not scored as a product."],
  ["Aionda", "A live mailbox. Password, passkey, and phrase. X25519 + ML-KEM-1024.", "Paper or helper key opens one share. Not a mailbox."],
  ["H33", "Soulbound identity and a login. Ed25519 plus Dilithium.", "The helper fingerprint is inside the signature. Not a token. Both category-5 signatures must verify."],
  ["Zentity", "OIDC, SD-JWT, and FHE.", "A ticket names one helper and hides the note. Not a login."],
  ["DeRec", "A helper protocol. ML-KEM-768 and SHA-384. Each helper gets ciphertext.", "The ciphertext sits once. SHA-512. Category-5 signatures. Not their messages."],
] as const;

type Report = {
  ok: boolean;
  steps: { id: string; ok: boolean; detail: string }[];
  ms: number;
  status: string;
};

export function SlipDesk() {
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState("");

  async function run() {
    setBusy(true);
    setError("");
    await new Promise((resolve) => setTimeout(resolve, 30));
    try {
      setReport((await rehearseSlipDesk()) as Report);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "slip desk failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mt-6 border border-line bg-paper p-4" data-testid="slip-desk">
      <h2 className="font-serif text-2xl">Slip desk</h2>
      <p className="mt-2 text-sm leading-relaxed">
        One pack. Three helpers. Two shares open a synthetic note. The paper strip is a 256-bit unwrap key, so a copy of the paper is not a share. That helper's key opens the same share. One ML-DSA-87 and one SLH-DSA-SHA2-256f cover a SHA-512 root. A release opens only against that signed pack. There is no elliptic curve on this path. It does not replace their codec, mailbox, login, or payment account.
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
      <button type="button" data-testid="slip-run" className="mt-3 min-h-11 bg-seal px-3 font-mono text-xs text-seal-ink disabled:opacity-40" disabled={busy} onClick={run}>
        {busy ? "Running slip desk…" : "Run the slip desk"}
      </button>
      {error ? <p className="mt-3 text-sm">{error}</p> : null}
      {report ? (
        <>
          <p className="mt-3 text-sm" data-testid="slip-status" role="status">
            {report.status} {report.ms} ms.
          </p>
          <ul className="mt-3 divide-y divide-line border border-line" data-testid="slip-steps">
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
