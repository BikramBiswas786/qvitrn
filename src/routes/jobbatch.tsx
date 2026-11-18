import { createFileRoute, Link } from "@tanstack/react-router";
import { MidnightRoute } from "@/components/qvitrn/midnight-route";
import { useState, useEffect } from "react";
import { TOPIC_ID, TOKEN_ID } from "@/lib/qvitrn/constants";
import { sha384Text } from "@/lib/qvitrn/hash";
import { QuickRun, useConnectedAccount } from "@/components/qvitrn/quick-run";

const JOBBATCH_MODES = [
  { id: "merkle-only", label: "merkle-only (default)" },
  { id: "stark-digest", label: "stark-digest" },
  { id: "stark-mldsa-verify", label: "stark-mldsa-verify (sigs in guest)" },
] as const;

export const Route = createFileRoute("/jobbatch")({ component: function MidnightGated() {
    return <MidnightRoute kind="jobbatch"><JobbatchPage /></MidnightRoute>;
  } });

type ApiErr = { ok: false; detail: string };

function JobbatchPage() {
  const [leavesText, setLeavesText] = useState("");
  const [workerAccountId, setWorker] = useState("0.0.11360721");
  const [dataOwnerAccountId, setOwner] = useState("0.0.11360722");
  const [gross, setGross] = useState(2);
  const [jobbatchMode, setJobbatchMode] = useState<"merkle-only" | "stark-digest" | "stark-mldsa-verify">("merkle-only");
  const [proverBackend, setProverBackend] = useState<"risc0-stark" | "sp1-stark">("risc0-stark");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(
    "Batched job receipts: N q-vitrn/job@1 intent hashes fold into a sorted-pair SHA-384 Merkle root under q-vitrn/jobbatch@1. One topic anchor, one 90/10 QVUSD royalty transfer. This is a Merkle batch, not a STARK / CAPSS proof.",
  );
  const [receipt, setReceipt] = useState<string | null>(null);
  const connected = useConnectedAccount();
  useEffect(() => {
    // Autofill from the connected wallet (Quick run above or /start).
    if (connected) {
      setWorker(connected);
    }
  }, [connected]);

  function leaves(): string[] {
    return leavesText
      .split(/[\s,]+/)
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
  }

  async function preview() {
    setBusy(true);
    setReceipt(null);
    try {
      const res = await fetch("/api/jobbatch", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          op: "preview",
          leaves: leaves(),
          workerAccountId,
          dataOwnerAccountId,
          gross,
        }),
      });
      const body = (await res.json()) as
        | {
            ok: true;
            root: string;
            n: number;
            worker: number;
            dataOwner: number;
            honesty: string;
            detail: string;
          }
        | ApiErr;
      if (!body.ok) {
        setNote(body.detail);
        return;
      }
      setNote(`${body.detail}\n${body.honesty}`);
      setReceipt(`root ${body.root}\nn ${body.n}\nworker ${body.worker} / dataOwner ${body.dataOwner} ${TOKEN_ID}`);
    } catch {
      setNote("The preview route did not answer.");
    } finally {
      setBusy(false);
    }
  }

  async function settle() {
    setBusy(true);
    setReceipt(null);
    try {
      const res = await fetch("/api/jobbatch", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          op: "settle",
          leaves: leaves(),
          workerAccountId,
          dataOwnerAccountId,
          gross,
          execute: true,
        }),
      });
      const body = (await res.json()) as
        | {
            ok: true;
            root: string;
            topicSequence: string | null;
            topicTx: string | null;
            settleTx: string | null;
            worker: number;
            dataOwner: number;
            honesty: string;
            detail: string;
          }
        | ApiErr;
      if (!body.ok) {
        setNote(body.detail);
        return;
      }
      setNote(`${body.detail}\n${body.honesty}`);
      setReceipt(
        [
          `root ${body.root}`,
          body.topicSequence ? `topic seq ${body.topicSequence}` : null,
          body.topicTx ? `topicTx ${body.topicTx}` : null,
          body.settleTx ? `settleTx ${body.settleTx}` : null,
          `worker ${body.worker} / dataOwner ${body.dataOwner}`,
        ]
          .filter(Boolean)
          .join("\n"),
      );
    } catch {
      setNote("The settle route did not answer.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-16">
      <header>
        <p className="font-mono text-xs tracking-widest text-muted uppercase">Innovation</p>
        <h1 className="mt-2 font-serif text-4xl">Job batch royalties</h1>
        <QuickRun ids={["jobbatch"]} />
        <p className="mt-3 text-sm leading-6">
          Merkle-batch many job receipts, anchor one root on topic {TOPIC_ID}, settle 90/10 in one transfer. Not a STARK.
          Docs: docs/qvitrn/JOB-BATCH.md.{" "}
          <Link to="/job" className="underline">
            Job
          </Link>
          .
        </p>
      <label className="mt-4 block font-mono text-xs">
        Mode (additive)
        <select className="mt-1 w-full border border-line bg-paper px-3 py-2" value={jobbatchMode} onChange={(e) => setJobbatchMode(e.target.value as typeof jobbatchMode)}>
          {JOBBATCH_MODES.map((m) => (
            <option key={m.id} value={m.id}>{m.label}</option>
          ))}
        </select>
      </label>
      <label className="mt-3 block font-mono text-xs">
        Prover backend (additive)
        <select className="mt-1 w-full border border-line bg-paper px-3 py-2" value={proverBackend} onChange={(e) => setProverBackend(e.target.value as typeof proverBackend)}>
          <option value="risc0-stark">risc0-stark (default)</option>
          <option value="sp1-stark">sp1-stark (SP1 compressed STARK — additive)</option>
        </select>
      </label>
      {proverBackend === "sp1-stark" ? (
        <p className="mt-2 font-mono text-[11px] text-muted">sp1-stark: desk uses Succinct SP1 compressed STARK (native/jobbatch-sp1). pqSound=true only without Groth16/Plonk wrap. Default remains risc0-stark.</p>
      ) : null}
      </header>

      <section className="flex flex-col gap-3 border border-line p-4">
        <label className="font-mono text-xs">
          Job intent hashes (one per line)
          <textarea
            className="mt-1 w-full border border-line px-3 py-2 font-mono text-xs"
            rows={6}
            value={leavesText}
            onChange={(e) => setLeavesText(e.target.value)}
            placeholder="96-hex intent hashes from q-vitrn/job@1"
          />
        </label>
        <button
          type="button"
          className="self-start border border-ink px-3 py-1 font-mono text-xs"
          onClick={() =>
            setLeavesText(
              [1, 2, 3, 4]
                .map((i) => sha384Text(`demo job ${i} ${workerAccountId} ${Date.now()} ${Math.random()}`))
                .join("\n"),
            )
          }
        >
          Use demo data (4 job hashes)
        </button>
        <label className="font-mono text-xs">
          Worker account
          <input
            className="mt-1 w-full border border-line px-3 py-2 font-mono text-sm"
            value={workerAccountId}
            onChange={(e) => setWorker(e.target.value.trim())}
          />
        </label>
        <label className="font-mono text-xs">
          Data owner account
          <input
            className="mt-1 w-full border border-line px-3 py-2 font-mono text-sm"
            value={dataOwnerAccountId}
            onChange={(e) => setOwner(e.target.value.trim())}
          />
        </label>
        <label className="font-mono text-xs">
          Gross QVUSD
          <input
            type="number"
            min={2}
            max={2}
            className="mt-1 w-full border border-line px-3 py-2 font-mono text-sm"
            value={gross}
            onChange={(e) => setGross(Number(e.target.value))}
          />
        </label>
        <button
          type="button"
          className="min-h-11 border border-ink px-4 font-mono text-sm disabled:opacity-50"
          onClick={preview}
          disabled={busy}
        >
          Preview Merkle batch
        </button>
        <button
          type="button"
          className="min-h-11 border border-ink bg-ink px-4 font-mono text-sm text-paper disabled:opacity-50"
          onClick={settle}
          disabled={busy}
        >
          Anchor + settle 90/10
        </button>
      </section>

      <p className="text-sm leading-6 whitespace-pre-wrap">{note}</p>
      {receipt ? (
        <pre className="overflow-x-auto border border-line bg-paper p-3 font-mono text-xs whitespace-pre-wrap">{receipt}</pre>
      ) : null}
    </main>
  );
}
