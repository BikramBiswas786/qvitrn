import { createFileRoute, Link } from "@tanstack/react-router";
import { MidnightRoute } from "@/components/qvitrn/midnight-route";
import { useMemo, useState, useEffect } from "react";
import { useServerFn } from "@tanstack/react-start";
import { checkRollup, postRollup } from "@/lib/qvitrn/fns";
import { TOPIC_ID } from "@/lib/qvitrn/constants";
import { sha384Text } from "@/lib/qvitrn/hash";
import { QuickRun, useConnectedAccount } from "@/components/qvitrn/quick-run";

export const Route = createFileRoute("/rollup")({ component: function MidnightGated() {
    return <MidnightRoute kind="rollup"><Rollup /></MidnightRoute>;
  } });

const STAGES = [
  ["1", "Gateway", "Hourly caps are live. The operator key is still an environment variable, not a hardware module. Transfers are still minted by the operator."],
  ["2", "Merkle rollup", "This page. Many leaves, one root on the topic. Proofs stay with you."],
  ["3", "Quantum cloud notary", "The first circuit failed with cloud-provider error 1517. A transpiled circuit is job dbnipo0ou4as73b4ll9g. No counts."],
  ["4", "PQC identity", "Live on the desk. ML-DSA-65 is checked before a seal. The signature is not written to the topic."],
  ["5", "Quantum randomness", "Not built. A server random number labeled quantum would be false."],
  ["6", "Privacy matcher", "Commit, reveal, and one uniform price at /api/auction. An ML-DSA-65 commit is accepted. A missing reveal is a plan. Nothing is sent to the topic."],
  ["7", "Lattice escrow", "Account 0.0.11354132 is a 2-of-3. The three keys are accounts this desk already holds."],
  ["8", "Protocol sandbox", "Local Bell tape: 500000 ppm on 00 and 11. Cloud-hardware sequence 29: 53, 45, 2. Not the same result. No credential."],
  ["9", "Workload escrow", "Escrow 0.0.11354201. Schedule 0.0.11354202 was deleted after a mirror check. 10 QVUSD went to 0.0.10728892. Sequence 25."],
  ["10", "Fault challenger", "Vault 0.0.11354662 holds 10000 QVUSD. Sequence 26. Nothing has been slashed."],
] as const;

function Rollup() {
  const post = useServerFn(postRollup);
  const check = useServerFn(checkRollup);
  const [raw, setRaw] = useState("");
  const [payee, setPayee] = useState("0.0.11132244");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<Awaited<ReturnType<typeof postRollup>> | null>(null);
  const [sequence, setSequence] = useState("");
  const [leaf, setLeaf] = useState("");
  const [proofText, setProofText] = useState("");
  const [verdict, setVerdict] = useState<string | null>(null);
  const connected = useConnectedAccount();
  useEffect(() => {
    // Autofill from the connected wallet (Quick run above or /start).
    if (connected) {
      setPayee(connected);
    }
  }, [connected]);

  const leaves = useMemo(() => {
    const lines = raw.split("\n").map((line) => line.trim()).filter((line) => line.length > 0).slice(0, 32);
    return lines.map((line) => (/^[0-9a-f]{96}$/.test(line) ? line : sha384Text(line)));
  }, [raw]);

  async function commit() {
    setBusy(true);
    setError(null);
    setVerdict(null);
    try {
      const result = await post({ data: { leaves, payee } });
      setReceipt(result);
      if (result.status === "anchored" && result.sequence) {
        setSequence(result.sequence);
        setLeaf(result.proofs[0]?.leaf ?? "");
        setProofText((result.proofs[0]?.proof ?? []).join("\n"));
      }
      if (result.status === "rejected" || result.status === "submit_failed") setError(result.detail);
      if (result.status === "prepared") setError(result.reason);
    } catch (err) {
      setError(err instanceof Error ? err.message : "The rollup did not post.");
    } finally {
      setBusy(false);
    }
  }

  async function confirm() {
    setBusy(true);
    setVerdict(null);
    try {
      const proof = proofText.split("\n").map((line) => line.trim()).filter((line) => line.length > 0);
      const result = await check({ data: { sequence, leaf, proof } });
      setVerdict(result.ok ? `Included in sequence ${result.sequence}.` : result.detail);
    } catch (err) {
      setVerdict(err instanceof Error ? err.message : "Verify failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-8 px-4 py-16">
      <header>
        <p className="font-mono text-xs tracking-widest text-muted uppercase">Stage 2</p>
        <h1 className="mt-2 font-serif text-4xl">One root</h1>
        <QuickRun ids={["rollup"]} />
        <p className="mt-3 text-sm leading-6">
          The topic {TOPIC_ID} gets only the root. The proofs are written to a public Hedera file, so they remain after this server stops. No QVUSD is minted for this post. This is not a private order book.
        </p>
      </header>
      <section className="flex flex-col gap-3">
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-mono text-xs tracking-widest text-muted uppercase">Lines or leaves</span>
          <textarea
            className="min-h-40 border border-line bg-paper px-3 py-2 font-mono text-sm"
            value={raw}
            placeholder={"one record per line\nhex leaves are kept as written"}
            onChange={(event) => setRaw(event.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-mono text-xs tracking-widest text-muted uppercase">Payee named on the root</span>
          <input
            className="min-h-11 border border-line bg-paper px-3 font-mono"
            value={payee}
            onChange={(event) => setPayee(event.target.value.trim())}
          />
        </label>
        <p className="font-mono text-xs text-muted">{leaves.length} leaves. Need 2 to 32.</p>
        <button
          type="button"
          className="min-h-11 border border-ink px-3 text-sm disabled:opacity-40"
          disabled={busy || leaves.length < 2}
          onClick={() => void commit()}
        >
          {busy ? "Posting…" : "Post the root"}
        </button>
        {error ? <p className="text-sm text-seal-ink">{error}</p> : null}
        {receipt?.status === "anchored" ? (
          <article className="bg-ink p-5 text-paper">
            <p className="font-mono text-xs tracking-widest uppercase">Root anchored</p>
            <p className="mt-2 font-mono text-sm break-all">Sequence {receipt.sequence}</p>
            <p className="mt-2 font-mono text-xs break-all">Proofs {receipt.fileId}</p>
            <p className="mt-2 font-mono text-xs break-all">{receipt.root}</p>
            <p className="mt-2 text-xs text-line">{receipt.bytes} bytes. Proofs are below, not on the topic.</p>
            <ul className="mt-3 flex flex-col gap-2 font-mono text-xs">
              {receipt.proofs.map((item) => (
                <li key={item.leaf} className="break-all">
                  {item.leaf}
                  <span className="mt-1 block text-line">{item.proof.join(" ")}</span>
                </li>
              ))}
            </ul>
          </article>
        ) : null}
      </section>
      <section className="flex flex-col gap-3">
        <h2 className="font-serif text-2xl">Check a leaf</h2>
        <p className="text-sm">
          Public read is <span className="font-mono">GET /api/verify?sequence=</span>. A proof check is{" "}
          <span className="font-mono">POST /api/verify</span> with sequence, leaf, and proof.
        </p>
        <input
          className="min-h-11 border border-line bg-paper px-3 font-mono text-sm"
          value={sequence}
          placeholder="sequence"
          onChange={(event) => setSequence(event.target.value.trim())}
        />
        <input
          className="min-h-11 border border-line bg-paper px-3 font-mono text-sm"
          value={leaf}
          placeholder="leaf"
          onChange={(event) => setLeaf(event.target.value.trim())}
        />
        <textarea
          className="min-h-24 border border-line bg-paper px-3 py-2 font-mono text-xs"
          value={proofText}
          placeholder="one sibling per line"
          onChange={(event) => setProofText(event.target.value)}
        />
        <button type="button" className="min-h-11 border border-line px-3 text-sm" disabled={busy} onClick={() => void confirm()}>
          Verify
        </button>
        {verdict ? <p className="text-sm">{verdict}</p> : null}
      </section>
      <section>
        <h2 className="font-serif text-2xl">The ten stages</h2>
        <p className="mt-2 text-sm">Only what is running is marked live. The rest are not on this desk.</p>
        <ol className="mt-4 flex flex-col gap-3">
          {STAGES.map(([n, title, note]) => (
            <li key={n} className="border-t border-line pt-3">
              <p className="font-mono text-xs text-muted">{n}</p>
              <p className="font-serif text-xl">{title}</p>
              <p className="text-sm leading-6">{note}</p>
            </li>
          ))}
        </ol>
        <p className="mt-6 text-sm">
          <Link to="/" className="underline">
            Back to the desk
          </Link>
        </p>
      </section>
    </main>
  );
}
