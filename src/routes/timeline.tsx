import { createFileRoute, Link } from "@tanstack/react-router";
import { MidnightRoute } from "@/components/qvitrn/midnight-route";
import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { listSeals } from "@/lib/qvitrn/fns";
import { TOPIC_ID } from "@/lib/qvitrn/constants";
import { formatMicroUsd } from "@/lib/qvitrn/royalty";

export const Route = createFileRoute("/timeline")({ component: function MidnightGated() {
    return <MidnightRoute kind="timeline"><Timeline /></MidnightRoute>;
  } });

function Timeline() {
  const load = useServerFn(listSeals);
  const [payee, setPayee] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rows, setRows] = useState<Awaited<ReturnType<typeof listSeals>> | null>(null);

  async function run() {
    setBusy(true);
    setError(null);
    try {
      const next = await load({ data: { payee } });
      setRows(next);
      if (!next.ok) setError(next.detail);
    } catch (err) {
      setError(err instanceof Error ? err.message : "The timeline could not be read.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col gap-6 px-4 py-10 sm:px-8">
      <Link to="/" className="font-mono text-xs tracking-widest text-muted uppercase">
        Back to the desk
      </Link>
      <h1 className="font-serif text-4xl">Account timeline</h1>
      <p className="text-base leading-relaxed text-muted">
        Seals on topic {TOPIC_ID} that name this account as payee. The window is the latest 25 messages. A match is a
        commitment, not a quantum result.
      </p>
      <div className="flex flex-col gap-2 sm:flex-row">
        <input
          className="ruled min-h-11 flex-1 bg-paper px-3 font-mono text-sm text-ink"
          value={payee}
          placeholder="0.0.10015230"
          onChange={(event) => setPayee(event.target.value.trim())}
        />
        <button
          type="button"
          className="min-h-11 bg-seal px-3 text-sm text-seal-ink disabled:opacity-40"
          disabled={busy || payee.length === 0}
          onClick={() => void run()}
        >
          {busy ? "Reading…" : "Read the topic"}
        </button>
      </div>
      {error ? <p className="text-sm text-seal">{error}</p> : null}
      {rows && rows.ok && rows.rows.length === 0 ? (
        <p className="text-sm text-muted">No seal for that account in the latest 25 messages.</p>
      ) : null}
      {rows && rows.ok && rows.rows.length > 0 ? (
        <ul className="flex flex-col gap-3">
          {rows.rows.map((row) => (
            <li key={row.sequence} className="ruled bg-paper px-3 py-3">
              <p className="font-mono text-xs text-seal">#{row.sequence}</p>
              <p className="mt-2 font-serif text-2xl">{row.tool || "Unnamed"}</p>
              <p className="mt-1 font-mono text-sm">
                {row.circ || "—"} · ${formatMicroUsd(row.gross)}
              </p>
              {row.payload ? <p className="mt-1 font-mono text-xs break-all text-muted">{row.payload}</p> : null}
              <p className="mt-1 font-mono text-xs text-muted">{row.consensus}</p>
            </li>
          ))}
        </ul>
      ) : null}
    </main>
  );
}
