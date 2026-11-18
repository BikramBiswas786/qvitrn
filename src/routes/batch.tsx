import { createFileRoute, Link } from "@tanstack/react-router";
import { MidnightRoute } from "@/components/qvitrn/midnight-route";
import { useCallback, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { WalletBar } from "@/components/qvitrn/wallet";
import { anchorJob } from "@/lib/qvitrn/fns";
import { PAYEES, TOKEN_ID, TOPIC_ID } from "@/lib/qvitrn/constants";
import { JOB_SCHEMA, canonicalJobBytes, type Job } from "@/lib/qvitrn/job";
import { generateMlDsa65, signMlDsa65, verifyMlDsa65 } from "@/lib/qvitrn/mldsa";
import { sha384Text } from "@/lib/qvitrn/hash";
import { toHex } from "@/lib/qvitrn/bytes";
import { formatMicroUsd, quoteRoyalty } from "@/lib/qvitrn/royalty";
import { FileVault } from "@/components/qvitrn/file-vault";
import { QuantumBatch } from "@/components/batch/quantum";
import { signPayment } from "@/lib/qvitrn/wallet";
import { transferAuthorizationMessage } from "@/lib/qvitrn/payer";
import { QuickRun } from "@/components/qvitrn/quick-run";

export const Route = createFileRoute("/batch")({ component: function MidnightGated() {
    return <MidnightRoute kind="batch"><Batch /></MidnightRoute>;
  } });

const UNITS = 1;
const RATE = 20_000;

function freshNonce(): string {
  const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789";
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
}

function canonicalBatch(lines: string[]): string {
  return ["q-vitrn/batch@1", ...lines].join("\n");
}

function Batch() {
  const submit = useServerFn(anchorJob);
  const [raw, setRaw] = useState("");
  const [title, setTitle] = useState("Batch seal");
  const [payee, setPayee] = useState<string>(PAYEES[0].id);
  const [nonce, setNonce] = useState("batch0001");
  const [keys, setKeys] = useState<{ publicKey: Uint8Array; secretKey: Uint8Array } | null>(null);
  const [signature, setSignature] = useState<Uint8Array | null>(null);
  const [payerSignature, setPayerSignature] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<Awaited<ReturnType<typeof anchorJob>> | null>(null);

  const lines = useMemo(
    () => raw.split("\n").map((line) => line.trim()).filter((line) => line.length > 0).slice(0, 32),
    [raw],
  );
  const digest = lines.length > 0 ? sha384Text(canonicalBatch(lines)) : "";
  const job: Job | null = useMemo(() => {
    if (!/^[0-9a-f]{96}$/.test(digest)) return null;
    const purpose = title.trim();
    if (purpose.length < 1 || purpose.length > 160) return null;
    return {
      schema: JOB_SCHEMA,
      tool: "batch_seal",
      payeeAccountId: payee,
      computeUnits: UNITS,
      rateMicroUsd: RATE,
      purpose,
      nonce,
      payloadSha384: digest,
    };
  }, [digest, title, payee, nonce]);
  const message = job ? canonicalJobBytes(job) : null;
  const verified = Boolean(keys && signature && message && verifyMlDsa65(signature, message, keys.publicKey));
  const royalty = quoteRoyalty(UNITS, RATE);
  const takeAccount = useCallback((id: string) => {
    setPayee(id);
    setSignature(null);
    setPayerSignature(null);
  }, []);

  async function commit() {
    if (!keys || !signature || !job) return;
    setBusy(true);
    setError(null);
    try {
      const result = await submit({
        data: {
          job,
          publicKeyHex: toHex(keys.publicKey),
          signatureHex: toHex(signature),
          payerSignatureHex: payerSignature ?? undefined,
        },
      });
      setReceipt(result);
      if (result.status === "rejected" || result.status === "submit_failed") setError(result.detail);
    } catch (err) {
      setError(err instanceof Error ? err.message : "The batch could not reach the operator.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col gap-6 px-4 py-10 sm:px-8">
      <Link to="/" className="font-mono text-xs tracking-widest text-muted uppercase">
        Back to the desk
      </Link>
      <h1 className="font-serif text-4xl">Batch seal</h1>
      <QuickRun ids={["batch"]} />
      <p className="text-base leading-relaxed text-muted">
        Pay once, cover the whole list: many lines, one SHA-384, one message on topic {TOPIC_ID}. The lines stay
        here. A later check pastes the same lines in the
        same order. Gross is {royalty.ok ? `$${formatMicroUsd(royalty.grossMicroUsd)}` : "—"} in testnet QVUSD, token{" "}
        {TOKEN_ID}. A hash commitment, not a zero-knowledge proof.
      </p>
      <QuantumBatch />
      <WalletBar onAccount={takeAccount} />
      <label className="flex flex-col gap-1">
        <span className="font-mono text-xs tracking-widest text-faint uppercase">One item per line, up to 32</span>
        <textarea
          className="ruled min-h-40 bg-paper px-3 py-3 font-mono text-sm text-ink"
          value={raw}
          maxLength={8000}
          onChange={(event) => {
            setRaw(event.target.value);
            setSignature(null);
            setPayerSignature(null);
          }}
        />
      </label>
      <p className="font-mono text-xs text-muted">
        {lines.length} lines. Root {digest || "—"}.
      </p>
      <label className="flex flex-col gap-1">
        <span className="font-mono text-xs tracking-widest text-faint uppercase">Title</span>
        <input
          className="ruled bg-paper px-3 py-3 font-mono text-sm text-ink"
          value={title}
          maxLength={160}
          onChange={(event) => {
            setTitle(event.target.value);
            setSignature(null);
            setPayerSignature(null);
          }}
        />
      </label>
      <label className="flex flex-col gap-1">
        <span className="font-mono text-xs tracking-widest text-faint uppercase">Payee</span>
        <input
          className="ruled bg-paper px-3 py-3 font-mono text-sm text-ink"
          value={payee}
          onChange={(event) => {
            setPayee(event.target.value.trim());
            setSignature(null);
            setPayerSignature(null);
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
            setPayerSignature(null);
          }}
        >
          Cut a key
        </button>
        <button
          type="button"
          className="min-h-11 flex-1 border border-ink px-3 text-sm disabled:opacity-40"
          disabled={!keys || !job}
          onClick={() => {
            if (!keys || !message) return;
            setSignature(signMlDsa65(message, keys.secretKey));
          }}
        >
          Sign the root
        </button>
        <button
          type="button"
          className="min-h-11 flex-1 border border-ink px-3 text-sm disabled:opacity-40"
          disabled={!royalty.ok || busy}
          onClick={() => {
            if (!royalty.ok) return;
            void signPayment(transferAuthorizationMessage(payee, royalty.grossMicroUsd, nonce))
              .then((signed) => {
                setPayerSignature(signed);
                setError(signed ? null : "The wallet did not return a signature.");
              })
              .catch(() => setError("The wallet did not sign the mint."));
          }}
        >
          {payerSignature ? "Mint signed" : "Sign the mint"}
        </button>
        <button
          type="button"
          className="min-h-11 flex-1 bg-seal px-3 text-sm text-seal-ink disabled:opacity-40"
          disabled={!verified || busy}
          onClick={() => void commit()}
        >
          {busy ? "Sealing…" : "Seal the batch"}
        </button>
        <button
          type="button"
          className="min-h-11 border border-line px-3 font-mono text-xs"
          onClick={() => {
            setNonce(freshNonce());
            setSignature(null);
            setPayerSignature(null);
          }}
        >
          New nonce
        </button>
      </div>
      <p className="font-mono text-xs text-muted">
        Nonce {nonce}. Root verify {signature ? (verified ? "holds" : "broken") : "unsigned"}. Mint signature{" "}
        {payerSignature ? "present" : "missing"}. A paid batch is refused until the payee account signs.
      </p>
      {error ? <p className="text-sm text-seal">{error}</p> : null}
      {receipt && receipt.status === "anchored" ? (
        <p className="text-sm">
          Sequence {receipt.sequence ?? "—"}. Root {digest}. Paste the same lines on Check to match the payload.
        </p>
      ) : null}
      <FileVault line="Integrity receipt · batch file" />
    </main>
  );
}
