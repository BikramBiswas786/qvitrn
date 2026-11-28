import { forwardRef } from "react";
import { TOPIC_ID } from "@/lib/qvitrn/constants";
import type { Verdict } from "@/lib/hub/evidence.mjs";

function SequenceLinks({ sequence, topic }: { sequence: string; topic: string }) {
  const sequences = sequence.split(/[^\d]+/).filter(Boolean);
  const topicId = topic || TOPIC_ID;
  if (sequences.length === 0) return <>{sequence || "none"}</>;
  return (
    <span>
      {sequences.map((item, index) => (
        <a key={item} className="underline" href={`https://hashscan.io/testnet/topic/${topicId}/${item}`} target="_blank" rel="noreferrer">
          {index > 0 ? ", " : ""}
          {item}
          <span className="sr-only"> (opens in a new tab)</span>
        </a>
      ))}
    </span>
  );
}

const TONE_CLASS: Record<Verdict["tone"], string> = {
  idle: "border-line-dark",
  pass: "border-emerald-500",
  amber: "border-amber-400",
  fail: "border-red-500",
  pending: "border-sky-400",
};

// Visible ring when the verdict takes focus after a check (WCAG 2.4.7).
const FOCUS_CLASS: Record<Verdict["tone"], string> = {
  idle: "focus:outline-foam",
  pass: "focus:outline-emerald-500",
  amber: "focus:outline-amber-400",
  fail: "focus:outline-red-500",
  pending: "focus:outline-sky-400",
};

function Icon({ tone }: { tone: Verdict["tone"] }) {
  if (tone === "idle") return null;
  const path =
    tone === "pass"
      ? "M4 10l4 4 8-8"
      : tone === "fail"
        ? "M5 5l10 10M15 5L5 15"
        : tone === "pending"
          ? "M6 3h8M6 17h8M7 3c0 4 6 4 6 7s-6 3-6 7M13 3c0 4-6 4-6 7s6 3 6 7"
          : "M10 3l8 14H2L10 3zM10 8v4M10 14v1";
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" className="h-5 w-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d={path} />
    </svg>
  );
}

/**
 * One verdict region for the Evidence desk: label + icon (never colour alone), headline, cause,
 * signer fingerprint and the testnet label, all inside role="status" aria-live="polite".
 * The next-step button sits just below the live region so it is not re-announced, and the
 * Technical proof disclosure stays outside it too.
 */
export const EvidenceVerdict = forwardRef<HTMLDivElement, { verdict: Verdict; onNext: (kind: NonNullable<Verdict["next"]>["kind"]) => void }>(
  function EvidenceVerdict({ verdict, onNext }, ref) {
    const rows = [
      ["Signature", "ML-DSA-65", verdict.rows.signature],
      ["File hash", "SHA-384", verdict.rows.file],
      ["Public log", "Hedera testnet", verdict.rows.log],
    ] as const;
    const proof = verdict.proof;
    return (
      <section className={`border-2 p-4 ${TONE_CLASS[verdict.tone]}`} aria-label="Verdict">
        <div ref={ref} id="hub-verdict" role="status" aria-live="polite" tabIndex={-1} className={`flex flex-col gap-2 outline-none focus:outline-2 focus:outline-offset-4 focus:outline-solid ${FOCUS_CLASS[verdict.tone]}`}>
          <p className="flex items-center gap-2 font-mono text-sm uppercase tracking-wide">
            <Icon tone={verdict.tone} />
            <span>{verdict.label}</span>
          </p>
          <p className="text-base leading-snug">{verdict.sentence}</p>
          {verdict.detail ? <p className="text-sm text-mist">{verdict.detail}</p> : null}
          {verdict.fingerprints.length > 0 ? (
            <p className="font-mono text-xs">
              Signer key {verdict.fingerprints.join(", ")}
            </p>
          ) : null}
          {verdict.warning ? <p className="text-sm">{verdict.warning}</p> : null}
          {verdict.tone !== "idle" || verdict.fingerprints.length > 0 ? (
            <p className="w-fit border border-line-dark px-2 py-0.5 font-mono text-xs uppercase">Testnet record, not evidence</p>
          ) : null}
        </div>
        {verdict.next ? (
          <button type="button" className="mt-2 min-h-11 w-fit rounded-md border border-line-dark px-4 font-mono text-sm" onClick={() => onNext(verdict.next!.kind)}>
            {verdict.next.text}
          </button>
        ) : null}
        <table className="mt-4 w-full text-left text-sm">
          <tbody>
            {rows.map(([name, kind, state]) => (
              <tr key={name} className="border-t border-line-dark">
                <th className="py-2 pr-3 font-normal">{name}</th>
                <td className="py-2 pr-3 font-mono text-xs text-mist">{kind}</td>
                <td className="py-2 font-mono text-xs">{state}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {proof ? (
          <details className="mt-3 text-xs">
            <summary className="cursor-pointer font-mono">Technical proof</summary>
            <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 break-all font-mono">
              <dt>Receipt format</dt>
              <dd>{proof.format}</dd>
              <dt>File fingerprint (SHA-384)</dt>
              <dd>{proof.fileSha384 || "no file dropped yet"}</dd>
              <dt>job.payloadSha384</dt>
              <dd>{proof.payloadSha384 || "absent"}</dd>
              <dt>Signature algorithm</dt>
              <dd>ML-DSA-65</dd>
              <dt>Key fingerprint (SHA-384 of the public key)</dt>
              <dd>{proof.keyFingerprints.join(", ")}</dd>
              <dt>Ledger pk commitment</dt>
              <dd>{proof.ledgerPk || "not read"}</dd>
              <dt>Topic</dt>
              <dd>{proof.topic ? `${proof.topic} (Hedera testnet)` : "none"}</dd>
              <dt>Sequence</dt>
              <dd>{proof.sequence ? <SequenceLinks sequence={proof.sequence} topic={proof.topic} /> : "none"}</dd>
              <dt>Consensus time</dt>
              <dd>{proof.consensus || "not read"}</dd>
              <dt>Writer</dt>
              <dd>{proof.writer || "not read"}</dd>
            </dl>
            {proof.format === "qv-hub-receipt@1" ? <p className="mt-2">The signature covers the job only, not the rest of this receipt.</p> : null}
          </details>
        ) : null}
      </section>
    );
  },
);
