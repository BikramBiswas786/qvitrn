import { createFileRoute, Link } from "@tanstack/react-router";
import { MidnightRoute } from "@/components/qvitrn/midnight-route";
import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { checkSeal } from "@/lib/qvitrn/fns";
import { TOPIC_ID } from "@/lib/qvitrn/constants";
import { consumeCanonical, sha384Text } from "@/lib/qvitrn/hash";
import { formatMicroUsd } from "@/lib/qvitrn/royalty";
import { QuickRun } from "@/components/qvitrn/quick-run";
import { QuantumBatch } from "@/components/batch/quantum";
import { ModelPanel } from "@/components/models/model-panel";

export const Route = createFileRoute("/check")({ component: function MidnightGated() {
    return <MidnightRoute kind="check"><Check /></MidnightRoute>;
  } });

function Check() {
  const lookup = useServerFn(checkSeal);
  const [text, setText] = useState("");
  const [digestField, setDigestField] = useState("");
  const [sequence, setSequence] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [spent, setSpent] = useState<string | null>(null);
  const [result, setResult] = useState<Awaited<ReturnType<typeof checkSeal>> | null>(null);

  const fromText = text.length > 0 ? sha384Text(text) : "";
  const batchLines = text.split("\n").map((line) => line.trim()).filter((line) => line.length > 0);
  const batchDigest = batchLines.length > 1 ? sha384Text(["q-vitrn/batch@1", ...batchLines].join("\n")) : "";
  const digest = fromText || digestField.trim();

  async function run() {
    setBusy(true);
    setError(null);
    setSpent(null);
    try {
      const next = await lookup({ data: { digest, sequence } });
      const resolved =
        next.ok && next.hits.length === 0 && batchDigest
          ? await lookup({ data: { digest: batchDigest, sequence } })
          : next;
      setResult(resolved);
      if (!resolved.ok) {
        setError(resolved.detail);
        return;
      }
      const first = resolved.hits[0];
      if (first) {
        const consume = sha384Text(consumeCanonical(String(first.sequence), digest || batchDigest));
        const mark = await lookup({ data: { digest: consume, sequence: "" } });
        if (mark.ok && mark.hits.length > 0) setSpent(`Spent at #${mark.hits[0].sequence}`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "The check could not reach the mirror.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col gap-6 px-4 py-10 sm:px-8">
      <Link to="/" className="font-mono text-xs tracking-widest text-muted uppercase">
        Back to the desk
      </Link>
      <h1 className="font-serif text-4xl">Check a seal</h1>
      <ModelPanel where="check" />
      <QuickRun ids={["check"]} />
      <p className="text-base leading-relaxed text-muted">
        Checking is free. Paste the document, or the SHA-384 you were given. This page asks the mirror for topic{" "}
        {TOPIC_ID} and reports a match. It does not submit a transaction, and it does not see a signature. A match
        means that digest was written. It does not mean quantum hardware ran.
      </p>
      <QuantumBatch mode="check" />
      <label className="flex flex-col gap-1">
        <span className="font-mono text-xs tracking-widest text-faint uppercase">Document</span>
        <textarea
          className="ruled min-h-32 bg-paper px-3 py-3 font-mono text-sm text-ink"
          value={text}
          maxLength={8000}
          onChange={(event) => setText(event.target.value)}
        />
      </label>
      <label className="flex flex-col gap-1">
        <span className="font-mono text-xs tracking-widest text-faint uppercase">Or the SHA-384 itself</span>
        <input
          className="ruled bg-paper px-3 py-3 font-mono text-sm text-ink"
          value={fromText || digestField}
          readOnly={fromText.length > 0}
          onChange={(event) => setDigestField(event.target.value.trim())}
        />
      </label>
      <label className="flex flex-col gap-1">
        <span className="font-mono text-xs tracking-widest text-faint uppercase">Sequence, if you have it</span>
        <input
          className="ruled bg-paper px-3 py-3 font-mono text-sm text-ink"
          inputMode="numeric"
          value={sequence}
          onChange={(event) => setSequence(event.target.value.trim())}
        />
      </label>
      <button
        type="button"
        className="min-h-11 bg-seal px-3 text-sm text-seal-ink disabled:opacity-40"
        disabled={busy || digest.length === 0}
        onClick={() => void run()}
      >
        {busy ? "Checking…" : "Check the topic"}
      </button>
      {error ? <p className="text-sm text-seal">{error}</p> : null}
      {spent ? <p className="text-sm text-seal">{spent}</p> : null}
      {result && result.ok && result.hits.length === 0 ? (
        <p className="text-sm text-muted">
          No match in the {result.scanned} messages read. The window is the sequence you named plus the latest 25. An
          older seal needs its sequence number.
        </p>
      ) : null}
      {result && result.ok && result.hits.length > 0 ? (
        <ul className="flex flex-col gap-3">
          {result.hits.map((hit) => (
            <li key={hit.sequence} className="ruled bg-paper px-3 py-3">
              <p className="font-mono text-xs text-seal">#{hit.sequence}</p>
              <p className="mt-2 font-serif text-2xl">{hit.tool || "Unnamed"}</p>
              <p className="mt-1 font-mono text-sm">
                {hit.matched} · {hit.circ || "—"} · {hit.payee || "—"} · ${formatMicroUsd(hit.gross)}
              </p>
              <p className="mt-1 font-mono text-xs text-muted">{hit.consensus}</p>
            </li>
          ))}
        </ul>
      ) : null}
    </main>
  );
}
