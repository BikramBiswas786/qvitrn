import { createFileRoute, Link } from "@tanstack/react-router";
import { MidnightRoute } from "@/components/qvitrn/midnight-route";
import { useCallback, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { WalletBar } from "@/components/qvitrn/wallet";
import { anchorJob, checkSeal } from "@/lib/qvitrn/fns";
import { PAYEES, TOKEN_ID, TOPIC_ID } from "@/lib/qvitrn/constants";
import { JOB_SCHEMA, canonicalJobBytes, type Job } from "@/lib/qvitrn/job";
import { generateMlDsa65, signMlDsa65, verifyMlDsa65 } from "@/lib/qvitrn/mldsa";
import { consumeCanonical, sha384Text } from "@/lib/qvitrn/hash";
import { toHex } from "@/lib/qvitrn/bytes";
import { formatMicroUsd, quoteRoyalty } from "@/lib/qvitrn/royalty";
import { QuickRun } from "@/components/qvitrn/quick-run";

export const Route = createFileRoute("/consume")({ component: function MidnightGated() {
    return <MidnightRoute kind="consume"><Consume /></MidnightRoute>;
  } });

const UNITS = 1;
const RATE = 5_000;

function Consume() {
  const submit = useServerFn(anchorJob);
  const lookup = useServerFn(checkSeal);
  const [sequence, setSequence] = useState("");
  const [text, setText] = useState("");
  const [payee, setPayee] = useState<string>(PAYEES[0].id);
  const [nonce, setNonce] = useState("consume01");
  const [keys, setKeys] = useState<{ publicKey: Uint8Array; secretKey: Uint8Array } | null>(null);
  const [signature, setSignature] = useState<Uint8Array | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<Awaited<ReturnType<typeof anchorJob>> | null>(null);

  const digest = text.length > 0 ? sha384Text(text) : "";
  const payload = /^[1-9][0-9]{0,9}$/.test(sequence) && /^[0-9a-f]{96}$/.test(digest)
    ? sha384Text(consumeCanonical(sequence, digest))
    : "";
  const job: Job | null = useMemo(() => {
    if (!payload) return null;
    return {
      schema: JOB_SCHEMA,
      tool: "consume_seal",
      payeeAccountId: payee,
      computeUnits: UNITS,
      rateMicroUsd: RATE,
      purpose: `Consume #${sequence}`,
      nonce,
      payloadSha384: payload,
    };
  }, [payload, payee, sequence, nonce]);
  const message = job ? canonicalJobBytes(job) : null;
  const verified = Boolean(keys && signature && message && verifyMlDsa65(signature, message, keys.publicKey));
  const royalty = quoteRoyalty(UNITS, RATE);
  const takeAccount = useCallback((id: string) => {
    setPayee(id);
    setSignature(null);
  }, []);

  async function confirmOpen() {
    if (!digest || !sequence) return;
    setBusy(true);
    setError(null);
    setOpen(null);
    try {
      const found = await lookup({ data: { digest, sequence } });
      if (!found.ok) {
        setError(found.detail);
        return;
      }
      const hit = found.hits.find((row) => String(row.sequence) === sequence);
      if (!hit) {
        setError("That sequence does not hold this document.");
        return;
      }
      const spent = await lookup({ data: { digest: payload, sequence: "" } });
      if (spent.ok && spent.hits.length > 0) {
        setError("A consume for this seal is already on the topic.");
        return;
      }
      setOpen(`#${sequence} is open. ${hit.tool || "seal"} · ${hit.payee || "—"}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "The topic could not be read.");
    } finally {
      setBusy(false);
    }
  }

  async function commit() {
    if (!keys || !signature || !job) return;
    setBusy(true);
    setError(null);
    try {
      const result = await submit({
        data: { job, publicKeyHex: toHex(keys.publicKey), signatureHex: toHex(signature) },
      });
      setReceipt(result);
      if (result.status === "rejected" || result.status === "submit_failed") setError(result.detail);
    } catch (err) {
      setError(err instanceof Error ? err.message : "The consume could not reach the operator.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col gap-6 px-4 py-10 sm:px-8">
      <Link to="/" className="font-mono text-xs tracking-widest text-muted uppercase">
        Back to the desk
      </Link>
      <h1 className="font-serif text-4xl">Consume a seal</h1>
      <QuickRun ids={["consume"]} />
      <p className="text-base leading-relaxed text-muted">
        Spend a seal exactly once. Hedera is a log, not a UTXO ledger, so this page writes a second message that
        names the sequence. The document stays here. The topic stores SHA-384 of{" "}
        <span className="font-mono">q-vitrn/consume@1</span>, the sequence, and the document hash. Gross is{" "}
        {royalty.ok ? `$${formatMicroUsd(royalty.grossMicroUsd)}` : "—"} in testnet QVUSD, token {TOKEN_ID}. Topic{" "}
        {TOPIC_ID}. A second consume is refused if the first is already in the latest messages.
      </p>
      <WalletBar onAccount={takeAccount} />
      <label className="flex flex-col gap-1">
        <span className="font-mono text-xs tracking-widest text-faint uppercase">Sequence of the open seal</span>
        <input
          className="ruled bg-paper px-3 py-3 font-mono text-sm text-ink"
          inputMode="numeric"
          value={sequence}
          onChange={(event) => {
            setSequence(event.target.value.trim());
            setSignature(null);
            setOpen(null);
          }}
        />
      </label>
      <label className="flex flex-col gap-1">
        <span className="font-mono text-xs tracking-widest text-faint uppercase">The same document</span>
        <textarea
          className="ruled min-h-32 bg-paper px-3 py-3 font-mono text-sm text-ink"
          value={text}
          maxLength={8000}
          onChange={(event) => {
            setText(event.target.value);
            setSignature(null);
            setOpen(null);
          }}
        />
      </label>
      <p className="font-mono text-xs text-muted">Document {digest || "—"}. Consume root {payload || "—"}.</p>
      <button
        type="button"
        className="min-h-11 border border-ink px-3 text-sm disabled:opacity-40"
        disabled={busy || !payload}
        onClick={() => void confirmOpen()}
      >
        Confirm it is open
      </button>
      {open ? <p className="text-sm">{open}</p> : null}
      <label className="flex flex-col gap-1">
        <span className="font-mono text-xs tracking-widest text-faint uppercase">Payee</span>
        <input
          className="ruled bg-paper px-3 py-3 font-mono text-sm text-ink"
          value={payee}
          onChange={(event) => {
            setPayee(event.target.value.trim());
            setSignature(null);
          }}
        />
      </label>
      <div className="flex flex-col gap-2 sm:flex-row">
        <button
          type="button"
          className="min-h-11 flex-1 border border-ink px-3 text-sm"
          onClick={() => {
            const next = generateMlDsa65();
            setKeys({ publicKey: next.publicKey, secretKey: next.secretKey });
            setSignature(null);
          }}
        >
          Cut a key
        </button>
        <button
          type="button"
          className="min-h-11 flex-1 border border-ink px-3 text-sm disabled:opacity-40"
          disabled={!keys || !job || !open}
          onClick={() => {
            if (!keys || !message) return;
            setSignature(signMlDsa65(message, keys.secretKey));
          }}
        >
          Sign the consume
        </button>
        <button
          type="button"
          className="min-h-11 flex-1 bg-seal px-3 text-sm text-seal-ink disabled:opacity-40"
          disabled={!verified || busy || !open}
          onClick={() => void commit()}
        >
          {busy ? "Writing…" : "Spend the seal"}
        </button>
      </div>
      {error ? <p className="text-sm text-seal">{error}</p> : null}
      {receipt && receipt.status === "anchored" ? (
        <p className="text-sm">Spent. Consume sequence {receipt.sequence ?? "—"}.</p>
      ) : null}
    </main>
  );
}
