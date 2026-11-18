import { createFileRoute, Link } from "@tanstack/react-router";
import { MidnightRoute } from "@/components/qvitrn/midnight-route";
import { useState } from "react";
import { TOPIC_ID } from "@/lib/qvitrn/constants";
import { BRIDGE_ATTEST_HONESTY } from "@/lib/qvitrn/bridge-attest";
import { QuickRun } from "@/components/qvitrn/quick-run";

export const Route = createFileRoute("/attest")({ component: function MidnightGated() {
    return <MidnightRoute kind="attest"><AttestPage /></MidnightRoute>;
  } });

function AttestPage() {
  const [chain, setChain] = useState<"ethereum-sepolia" | "bitcoin-testnet">("ethereum-sepolia");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(BRIDGE_ATTEST_HONESTY);
  const [payload, setPayload] = useState<string>("");
  const [sequence, setSequence] = useState("");
  const [receipt, setReceipt] = useState<string | null>(null);

  async function fetchHeader() {
    setBusy(true);
    setReceipt(null);
    try {
      const res = await fetch("/api/attest", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ op: "fetch", chain }),
      });
      const body = await res.json();
      if (!body.ok) {
        setNote(String(body.detail ?? "fetch failed"));
        return;
      }
      setPayload(JSON.stringify(body.payload, null, 2));
      setNote(`Fetched ${body.payload.chain} height ${body.payload.height}. Sign offline with threshold ML-DSA-65, then anchor.`);
    } catch {
      setNote("The fetch route did not answer.");
    } finally {
      setBusy(false);
    }
  }

  async function verifySeq() {
    setBusy(true);
    try {
      const res = await fetch("/api/attest", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ op: "verify", sequence }),
      });
      const body = await res.json();
      setReceipt(JSON.stringify(body, null, 2));
      setNote(body.ok ? String(body.detail) : String(body.detail ?? "verify failed"));
    } catch {
      setNote("The verify route did not answer.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto max-w-3xl px-4 py-10">
      <p className="font-mono text-xs tracking-widest text-muted uppercase">Bridge desk</p>
      <h1 className="mt-2 font-serif text-4xl">PQ attestation</h1>
      <QuickRun ids={["attest"]} />
      <p className="mt-4 text-lg leading-relaxed text-ink/90">{BRIDGE_ATTEST_HONESTY}</p>
      <p className="mt-2 font-mono text-xs text-muted">
        Schema q-vitrn/bridge-attest@1 · topic {TOPIC_ID} · desk-held test keys only · see{" "}
        <Link to="/tthreshold">/tthreshold</Link> for level-65 threshold signing.
      </p>

      <section className="mt-8 space-y-4 rounded border border-line bg-paper p-4">
        <label className="block font-mono text-xs">
          Foreign chain
          <select
            className="mt-1 w-full rounded border border-line p-2"
            value={chain}
            onChange={(e) => setChain(e.target.value as typeof chain)}
          >
            <option value="ethereum-sepolia">Ethereum Sepolia (finalized)</option>
            <option value="bitcoin-testnet">Bitcoin testnet tip</option>
          </select>
        </label>
        <button
          type="button"
          disabled={busy}
          onClick={fetchHeader}
          className="rounded bg-ink px-4 py-2 font-mono text-sm text-paper disabled:opacity-50"
        >
          Fetch header
        </button>
        {payload ? (
          <pre className="overflow-x-auto rounded bg-ink/5 p-3 font-mono text-xs">{payload}</pre>
        ) : null}
      </section>

      <section className="mt-6 space-y-4 rounded border border-line bg-paper p-4">
        <label className="block font-mono text-xs">
          Topic sequence
          <input
            className="mt-1 w-full rounded border border-line p-2"
            value={sequence}
            onChange={(e) => setSequence(e.target.value)}
            placeholder="e.g. 70"
          />
        </label>
        <button
          type="button"
          disabled={busy || !sequence}
          onClick={verifySeq}
          className="rounded bg-ink px-4 py-2 font-mono text-sm text-paper disabled:opacity-50"
        >
          Verify on mirror
        </button>
        {receipt ? <pre className="overflow-x-auto rounded bg-ink/5 p-3 font-mono text-xs">{receipt}</pre> : null}
      </section>

      <p className="mt-6 font-mono text-xs text-muted">{note}</p>
    </main>
  );
}
